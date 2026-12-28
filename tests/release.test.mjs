// Isolated route tests. All database, delivery and provider dependencies are in memory.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import crypto from "node:crypto";
import util from "node:util";
import * as jose from "jose";
import ts from "typescript";
const env={NODE_ENV:"production",JWT_SECRET:crypto.randomBytes(48).toString("hex"),FAST2SMS_API_KEY:"in-memory-stub"};
function load(path,imports={}){
  const compiled=ts.transpileModule(readFileSync("src/"+path+".ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}});
  const result={};
  Function("exports","require","process","fetch",compiled.outputText)(result,key=>{
    assert.ok(Object.hasOwn(imports,key),"Unmocked dependency "+key);
    return imports[key];
  },{env},()=>{throw Error("No external calls allowed");});
  return result;
}
const password=load("lib/password",{crypto,util});
const req=body=>({json:async()=>body,cookies:{},headers:{}});
function fixtures(db,user){
  const cookies=new Map();
  const modules={"next/server":{NextResponse:{json:(obj,opt)=>Object.assign(Response.json(obj,opt),{cookies})}},
    "@/lib/supabase":{getSupabase:()=>db,supabaseAdmin:db},"@/lib/auth":{getUserFromRequest:async()=>user},
    "@/lib/rateLimit":{getClientIP:()=>"fixture",rateLimits:{api:()=>({allowed:true}),auth:()=>({allowed:true})}},
    "@/lib/api-errors":{isDbConfigured:()=>true,serviceUnavailable:()=>Response.json({},{status:503})},
    "@/lib/password":password,"node:crypto":crypto,"@/lib/push-server":{createNotification:async()=>{}},
    "@/lib/razorpay":{getRazorpayMode:()=>"live"}};
  return {modules,cookies};
}
for(const role of ["worker","hirer"])test("isolated "+role+" recovery → login → session revocation",async()=>{
  const row={id:"fixture",user_type:role,is_active:true,password_hash:null,phone:"fixture"};
  let code,digest;
  const db={from(){return {select(){return this;},limit(){return this;},eq(){return this;},maybeSingle(){return {data:row};}};},
    rpc:async(name,p)=>{
      if(name==="request_account_recovery"){digest=p.p_digest;return {data:true};}
      if(p.p_digest!==digest)return {data:false};
      row.email=p.p_email;row.password_hash=p.p_password_hash;digest=null;
      return {data:true};
    }};
  const {modules,cookies}=fixtures(db);
  const auth=load("lib/auth",{jose,"./supabase":modules["@/lib/supabase"]});
  modules["@/lib/auth"]=auth;
  modules["@/lib/otp"]={generateNumericOtp:()=>"123456",normalizePhone:v=>v,sendSMSFallback:async(_,v)=>{code=v;return true;}};
  const recover=load("app/api/auth/forgot-password/route",modules);
  const data={phone:"9000000000",password:"fixtureOnly123",email:"fixture@example.invalid"};
  const send=await recover.POST(req({...data,action:"send"}));
  assert.deepEqual(await send.json(),{success:true});assert.equal(code,"123456");
  assert.equal((await recover.POST(req({...data,action:"reset",code:"000000"}))).status,400);
  assert.equal(row.password_hash,null);
  assert.equal((await recover.POST(req({...data,action:"reset",code}))).status,200);
  assert.equal((await recover.POST(req({...data,action:"reset",code}))).status,400);
  const login=load("app/api/auth/login/route",modules);
  const res=await login.POST(req({email:data.email,password:data.password}));
  assert.equal(res.status,200);
  assert.equal((await res.json()).userType,role);
  const jar={get:name=>({value:cookies.get(name)})};
  assert.equal((await auth.getUserFromRequest(jar))?.userType,role);
  row.password_set_at=new Date(Date.now()+5000).toISOString();
  assert.equal(await auth.getUserFromRequest(jar),null);
});
for(const [who,action,want] of [["h","request_cash",200],["h","confirm_cash",403],["w","confirm_cash",200],["w","request_cash",403]]){
  test("cash acknowledgement "+who+" "+action,async()=>{
    const row={id:"b",hirer_id:"h",worker_id:"w",status:"completed",total_amount:500,payment_status:"pending",checkout_mode:action==="confirm_cash"?"cash":null,cash_requested_at:"now"};
    const db={from(){return {select(){return this;},eq(){return this;},is(){return this;},update(){return this;},maybeSingle(){return {data:row};}};}};
    const api=load("app/api/payments/route",fixtures(db,{sub:who}).modules);
    assert.equal((await api.POST(req({bookingId:"b",action}))).status,want);
  });
}
for(const amount of [350,300])test("quote decision verifies agreed total "+amount,async()=>{
  let change;
  const db={from(){return {select(){return this;},eq(){return this;},single(){return {data:{status:"quote_sent",hirer_id:"h",worker_quote:300,parts_cost:50}};},
    update(v){change=v;return this;},maybeSingle(){return {data:{id:"b"}};}};}};
  const api=load("app/api/bookings/quote/route",fixtures(db,{sub:"h"}).modules);
  const res=await api.PATCH(req({bookingId:"b",action:"approve",amount}));
  assert.equal(res.status,amount===350?200:409);
  if(amount===350){assert.equal(change.status,"arrived");assert.equal(change.total_amount,350);}else assert.equal(change,undefined);
});

// Two independent cookie jars, real signup, hashing, JWT and route handlers.
// Table writes, matching/acceptance RPCs, provider capture and push stay in this process.
// Database behaviour is covered independently by tests/sql/booking-rollback.sql.
test("two sessions: profile, scheduled visit, chat, tracking, quote, checkout, review, SOS and closure",async()=>{
  const tables={}, notices=[];
  const table=n=>tables[n]??=[];
  function add(n,row){
    const record={id:crypto.randomUUID(),...row};
    table(n).push(record);
    return record;
  }
  const db={
    from(n){
      let rows=table(n),patch,one=false,remove=false;
      const enrich=r=>({...r,users:table("users").find(u=>u.id===r.id),jobs:table("jobs").find(j=>j.id===r.job_id)});
      const filter=f=>{rows=rows.filter(f);return q;};
      const q={
        select(){return q;},order(k,{ascending=true}={}){rows=[...rows];if(!ascending)rows.reverse();return q;},
        limit(x){rows=rows.slice(0,x);return q;},range(a,b){rows=rows.slice(a,b+1);return q;},single(){one=true;return q;},maybeSingle(){return q.single();},
        eq(k,v){return filter(r=>k==="users.is_active"?enrich(r).users.is_active===v:k==="jobs.status"?enrich(r).jobs.status===v:r[k]===v);},
        neq(k,v){return filter(r=>r[k]!==v);},is(k,v){return filter(r=>(r[k]??null)===v);},
        or(expr){return filter(r=>expr.split(",").some(c=>{const [k,,v]=c.split(".");return r[k]===v;}));},
        in(k,vs){return filter(r=>vs.includes(r[k]));},gt(k,v){return filter(r=>r[k]>v);},
        gte(k,v){return filter(r=>r[k]>=v);},lte(k,v){return filter(r=>r[k]<=v);},
        insert(x){rows=[x].flat().map(r=>add(n,r));return q;},upsert(x){if(n==="worker_profiles"&&x.id&&rows.some(r=>r.id===x.id)){Object.assign(rows.find(r=>r.id===x.id),x);return q;}return q.insert(x);},
        update(x){patch=x;return q;},delete(){remove=true;return q;},
        then(ok){if(patch)rows.forEach(r=>Object.assign(r,patch));const result=rows.map(enrich);if(remove)tables[n]=table(n).filter(r=>!rows.includes(r));ok({data:one?result[0]??null:result,count:result.length});}
      };
      return q;
    },
    async rpc(name,p){
      if(name==="get_nearby_workers")return {data:table("worker_profiles").filter(w=>w.is_online&&w.trade_primary===p.trade_filter).map(w=>({...w,distance_km:1,eta_minutes:5}))};
      if(name==="kaizy_set_default_address"){
        const own=table("saved_locations").filter(r=>r.user_id===p.p_user);
        if(!own.some(r=>r.id===p.p_address))return {data:false};
        own.forEach(r=>{r.is_default=r.id===p.p_address;r.is_primary=r.is_default;});return {data:true};
      }
      if(name==="kaizy_request_closure"){
        const u=table("users").find(r=>r.id===p.p_user);
        u.is_active=false;return {data:"pending_review"};
      }
      assert.equal(name,"accept_job_atomic");
      const alert=table("job_alerts").find(r=>r.id===p.p_alert_id&&r.worker_id===p.p_worker_id);
      const job=table("jobs").find(r=>r.id===alert.job_id);
      job.status="booked";alert.status="accepted";
      const b=add("bookings",{job_id:job.id,worker_id:alert.worker_id,hirer_id:job.hirer_id,status:"accepted",otp:"5432",scheduled_for:job.scheduled_for,payment_status:"pending",checkout_mode:null});
      return {data:{success:true,booking_id:b.id,job_id:job.id}};
    }
  };
  function client(){
    const {modules,cookies}=fixtures(db);
    modules["@/lib/auth"]=load("lib/auth",{jose,"./supabase":modules["@/lib/supabase"]});
    modules["@/lib/otp"]={normalizePhone:v=>v};
    modules["@/lib/ops"]={uuid:v=>typeof v==="string"&&/^[0-9a-f-]{36}$/i.test(v)};
    modules["@/lib/api-errors"].dbUnavailableIfUnconfigured=()=>null;
    modules["@/lib/razorpay"]={getRazorpayMode:()=>"test",isDummyOrderId:()=>false,
      createEscrowOrder:async({amount})=>({orderId:"order_fixture",amountPaise:amount*100,currency:"INR",mode:"test",testMode:true}),
      verifyPaymentSignature:()=>true,hasCapturedPayment:async(id,order,amount)=>id==="pay_fixture"&&order==="order_fixture"&&amount===350};
    modules["@/lib/rateLimit"].rateLimits.jobCreate=()=>({allowed:true});
    modules["@/lib/supabase"].calculateJobPricing=async()=>({workerCharge:350});
    modules["@/lib/supabase"].calculateDistance=()=>1;
    modules["@/lib/push-server"].createNotification=async(...args)=>{notices.push(args);};
    return async(path,body,expected=200,method=body?"POST":"GET",params={})=>{
      const route=load("app/api/"+path.split("?")[0]+"/route",modules);
      const response=await route[method]({...req(body),url:"https://fixture.invalid/"+path,cookies:{get:key=>({value:cookies.get(key)})}},{params:Promise.resolve(params)});
      const result=await response.json();
      assert.equal(response.status,expected,path+" "+(result.error||""));
      if(expected===200)assert.equal(result.success,true,path);
      return result;
    };
  }
  const customer=client(),worker=client();let customerPassword;
  for(const [actor,userType,phone] of [[worker,"worker","9000000001"],[customer,"hirer","9000000002"]]){
    const details={name:"QA "+userType,userType,phone,email:userType+"@example.invalid",password:crypto.randomBytes(16).toString("hex")+"A1!",skills:["plumber"],language:userType==="worker"?"ta":"xx"};
    await actor("auth/signup",details);
    assert.equal(table("users").find(u=>u.user_type===userType).language,userType==="worker"?"ta":"en");
    const {password,email}=details;if(userType==="hirer")customerPassword=password;
    await actor("auth/logout",{});
    await actor("auth/profile",{name:"Logged out"},401);
    await actor("auth/login",{phone,password:"wrong"},401);
    await actor("auth/login",{phone:"12",password},400);
    await actor("auth/login",{phone,email,password},400);
    for(const id of [{email},{phone},{phone:"+91 "+phone.slice(0,5)+" "+phone.slice(5)}]){
      const logged=await actor("auth/login",{...id,password});
      assert.equal(logged.userType,userType);
      assert.equal(logged.user.email,email);
    }
  }
  const workerId=table("worker_profiles")[0].id;
  const point={lat:11.01,lng:76.95,address:"Fixture only",trade:"plumber"};
  await customer("auth/profile",{...point,name:"QA customer"});
  await customer("auth/me",{email:"qa-updated@example.invalid"},403,"PATCH");
  await customer("auth/me",{name:"QA updated",email:" QA-UPDATED@example.invalid ",company_name:"Fixture business",currentPassword:customerPassword},200,"PATCH");
  const ownProfile=(await customer("auth/me")).data;
  assert.equal(ownProfile.name,"QA updated");
  assert.equal(ownProfile.email,"qa-updated@example.invalid");
  assert.equal(ownProfile.company_name,"Fixture business");
  assert.notEqual((await worker("auth/me")).data.email,ownProfile.email);

  assert.equal(table("saved_locations")[0].latitude,point.lat);
  const address=(await customer("saved-addresses",{label:"Work",address:"Isolated fixture",latitude:11,longitude:77})).data;
  assert.ok((await customer("saved-addresses")).data.some(r=>r.id===address.id));
  assert.equal((await worker("saved-addresses")).data.length,0);
  await worker("saved-addresses",{id:address.id,label:"Work",address:"Wrong owner"},404);
  await worker("saved-addresses?id="+address.id,undefined,404,"DELETE");
  await worker("saved-addresses",{id:address.id},404,"PATCH");
  await customer("saved-addresses",{id:address.id},200,"PATCH");
  assert.equal((await customer("saved-addresses")).data.filter(r=>r.is_default).length,1);
  assert.equal((await customer("saved-addresses")).data.find(r=>r.is_default).id,address.id);
  const home=table("saved_locations").find(r=>r.id!==address.id);
  await customer("saved-addresses",{id:home.id},200,"PATCH");
  assert.equal((await customer("saved-addresses")).data.find(r=>r.is_default).id,home.id);
  await customer("saved-addresses",{id:address.id,label:"Work",address:"Updated fixture"});
  await customer("saved-addresses?id="+address.id,undefined,200,"DELETE");
  assert.ok(!(await customer("saved-addresses")).data.some(r=>r.id===address.id));
  const notice=add("notifications",{user_id:table("users").find(u=>u.user_type==="hirer").id,type:"BOOKING_ACCEPTED",title:"Fixture",is_read:false});
  assert.ok((await customer("notifications?limit=30&offset=0")).data.some(n=>n.id===notice.id));
  assert.equal((await worker("notifications?limit=30")).data.length,0);
  await worker("notifications/read",{notificationId:notice.id},404,"PUT");
  await customer("notifications/read",{notificationId:notice.id},200,"PUT");
  assert.equal(notice.is_read,true);
  const registration={name:"QA worker",trade:"plumber",pricing:[{problem_type:"tap",price_min:300,price_max:400}]};
  await customer("auth/register-worker",registration,403);
  await worker("auth/register-worker",registration);
  assert.equal(table("worker_pricing")[0].price_min,300);
  assert.ok(table("worker_profiles")[0].availability_days.includes("mon"));
  await worker("auth/profile",{name:"QA plumber"});
  await worker("workers/toggle",{isOnline:true,latitude:11.02,longitude:76.96});
  const profile=await customer("workers/[id]",undefined,200,"GET",{id:workerId});
  assert.equal(profile.data.name,"QA plumber");
  const day=new Date(Date.now()+86400000+19800000).toISOString().slice(0,10);
  const scheduledFor=new Date(day+"T18:00:00+05:30").toISOString();
  await customer("jobs/create",{...point,workerId,scheduledFor});
  const alert=(await worker("workers/alerts")).data;
  assert.equal(alert.scheduledFor,scheduledFor);
  const {bookingId}=(await worker("jobs/accept",{alertId:alert.id})).data;
  const start={action:"start",bookingId,workerLat:11.02,workerLng:76.96};
  await worker("tracking",start,409);
  const change=(status,code=200)=>worker("bookings/status",{booking_id:bookingId,status},code);
  await change("en_route",409);
  await customer("chat",{bookingId,content:"6 PM?"});
  await worker("chat",{bookingId,content:"Confirmed"});
  for(const actor of [customer,worker])assert.deepEqual((await actor("chat?booking_id="+bookingId)).data.map(r=>r.content),["6 PM?","Confirmed"]);
  await customer("chat",{bookingId:crypto.randomUUID(),content:"Wrong room"},403);
  const b=table("bookings")[0];
  b.scheduled_for=new Date(Date.now()+1800000).toISOString();
  await worker("tracking",start);
  assert.equal(table("tracking_sessions")[0].dest_lat,point.lat);
  await change("en_route");
  await change("arrived",409);
  b.scheduled_for=new Date(Date.now()-1000).toISOString();
  await change("arrived");
  await worker("bookings/quote",{bookingId,diagnosis:"Fixture",suggestedAmount:350,complexityLevel:"simple"});
  await customer("bookings/quote",{bookingId,action:"approve",amount:350},200,"PATCH");
  await worker("tracking",{action:"verify_otp",bookingId,otp:b.otp});
  await change("in_progress");await change("completed");
  await customer("reviews",{booking_id:bookingId,rating:5},409);
  const order=(await customer("payments/create-order",{bookingId})).data;
  assert.equal(order.amount,35000);
  assert.equal(order.mode,"test");
  const payment={bookingId,orderId:order.orderId,paymentId:"pay_fixture",signature:"mock"};
  await customer("payments/verify",payment);
  await customer("payments/verify",payment);
  assert.equal(table("earnings").length,0);
  assert.equal(b.payment_status,"captured");
  await worker("reviews/hirer",{bookingId,rating:3,comment:"Test customer"});
  assert.equal(table("hirer_reviews")[0].hirer_id,b.hirer_id);
  await customer("reviews",{booking_id:bookingId,rating:5,comment:"QA only"});
  assert.equal(table("reviews")[0].rating,5);
  assert.equal((await customer("reviews?workerId="+workerId)).data.length,0);
  const sos=await customer("dispatch/sos",{...point,problemType:"pipe_burst"});
  assert.equal(sos.workersNotified,1);
  assert.equal(notices.at(-1)[0],workerId);
  assert.equal(notices.at(-1)[4].url,"/dashboard/worker");
  const urgent=(await worker("workers/alerts")).data;
  assert.equal(urgent.isEmergency,true);
  const accepted=await worker("jobs/accept",{alertId:urgent.id});
  await worker("bookings/status",{booking_id:accepted.data.bookingId,status:"cancelled"});
  for(const actor of [worker,customer]){
    await actor("auth/delete-account",{},400);
    await actor("auth/delete-account",{confirm:"DELETE"});
    await actor("auth/profile",{name:"Closed"},401);
  }
});

test("chat retries retain the same message and cannot replay another sender's ID",async()=>{
 const id=crypto.randomUUID(),rows=[];let status="en_route",viewer="h",limit;
 const db={from(name){
   let filters=[],row;
   const q={select(){return q},eq(k,v){filters.push([k,v]);return q},order(){return q},limit(n){limit=n;return q},insert(v){row=v;return q},
     single(){if(name==="bookings")return {data:{hirer_id:"h",worker_id:"w",status}};if(rows.some(x=>x.id===row.id))return {error:{code:"23505"}};rows.push(row);return {data:row}},
     maybeSingle(){return {data:rows.find(x=>filters.every(([k,v])=>x[k]===v))}},
     then(resolve){resolve({data:rows.filter(x=>filters.every(([k,v])=>x[k]===v))})}};
   return q;
 }};
 const {modules}=fixtures(db);modules["@/lib/auth"].getUserFromRequest=async()=>({sub:viewer});
 const chat=load("app/api/chat/route",modules),body={bookingId:"b",content:"On the way",messageId:id};
 assert.equal((await chat.POST(req(body))).status,200);
 assert.equal((await chat.POST(req(body))).status,200);assert.equal(rows.length,1);
 assert.equal((await chat.POST(req({...body,content:"Different"}))).status,409);
 viewer="w";assert.equal((await chat.POST(req(body))).status,409);
 viewer="outsider";assert.equal((await chat.POST(req(body))).status,403);
 viewer="h";status="cancelled";assert.equal((await chat.POST(req({...body,messageId:crypto.randomUUID()}))).status,409);
 const result=await chat.GET({url:"https://example.invalid/api/chat?booking_id=b&limit=99999",cookies:{}});
 assert.equal(result.status,200);assert.equal((await result.json()).canSend,false);assert.equal(limit,200);assert.equal(rows.length,1);
});

test("SOS request replay is scoped to the customer and never creates a second alert",async()=>{
 const id=crypto.randomUUID();let viewer="h",job={id,hirer_id:"h",job_type:"sos",status:"searching",expires_at:"2026-12-27T12:00:00Z"},writes=0;
 const db={from(name){assert.equal(name,"jobs");return {select(){return this},eq(){return this},maybeSingle(){return {data:job}},insert(){writes++;throw Error("duplicate write")}}},rpc(){throw Error("duplicate search")}};
 const {modules}=fixtures(db);modules["@/lib/auth"].getUserFromRequest=async()=>({sub:viewer,userType:"hirer"});
 modules["@/lib/api-errors"].dbUnavailableIfUnconfigured=()=>null;
 const dispatch=load("app/api/dispatch/sos/route",modules),body={lat:13,lng:80,address:"Fixture",problemType:"pipe_burst",requestId:id};
 const replay=await dispatch.POST(req(body));assert.equal(replay.status,200);assert.equal((await replay.json()).reused,true);
 viewer="other";assert.equal((await dispatch.POST(req(body))).status,409);assert.equal(writes,0);
});

test("operations administrator identity is checked by exact immutable account ID",async()=>{
 let user={sub:"ordinary",phone:"founder-phone",iat:Date.now()/1000},seen;
 const db={from(table){assert.equal(table,"ops_admin_members");return {select(){return this},eq(k,v){assert.equal(k,"user_id");seen=v;return this},maybeSingle(){return {data:seen==="founder"?{user_id:seen}:null}}}}};
 const deps=fixtures(db,user).modules;
 deps["@/lib/auth"].getUserFromRequest=async()=>user;
 const ops=load("lib/ops",deps);
 assert.equal((await ops.requireAdmin({})).error.status,403);
 user={sub:"founder",phone:"different-phone",iat:Date.now()/1000};
 assert.equal((await ops.requireAdmin({})).user.sub,"founder");
 user=null;assert.equal((await ops.requireAdmin({})).error.status,401);
});
test("support case route rejects unauthenticated and invalid requests, never calls booking cancellation",async()=>{
 const id=crypto.randomUUID(),booking=crypto.randomUUID();let actor={sub:"h"},calls=[];
 const db={rpc:async(name,args)=>{calls.push([name,args]);return {data:{id,status:"open"}}}};
 const deps=fixtures(db).modules;deps["@/lib/auth"].getUserFromRequest=async()=>actor;deps["@/lib/ops"]=load("lib/ops",deps);
 const route=load("app/api/support/cases/route",deps);
 assert.equal((await route.POST(req({requestId:id,category:"quality",description:"Fixture report"}))).status,400);
 actor=null;assert.equal((await route.POST(req({requestId:id,bookingId:booking,category:"quality",description:"Fixture report"}))).status,401);assert.equal(calls.length,0);
 actor={sub:"h"};assert.equal((await route.POST(req({requestId:id,bookingId:booking,category:"quality",description:"Fixture report",userId:"fake"}))).status,200);
 assert.deepEqual(calls,[["kaizy_ops_create_case",{p_actor:"h",p_id:id,p_booking:booking,p_category:"quality",p_description:"Fixture report"}]]);
});
test("KYC rejects anonymous and never writes an unverified identity claim",async()=>{
 let actor=null;
 const deps=fixtures({from(){throw Error("verification must not write")}}).modules;
 deps["@/lib/auth"].getUserFromRequest=async()=>actor;
 const route=load("app/api/kyc/route",deps);
 assert.equal((await route.POST(req({action:"weekly_liveness"}))).status,401);
 actor={sub:"h",userType:"hirer"};assert.equal((await route.POST(req({action:"weekly_liveness"}))).status,403);
 actor={sub:"w",userType:"worker"};assert.equal((await route.POST(req({action:"weekly_liveness"}))).status,501);
});

test("KaizyBot active booking lookup uses authenticated API and does not invent booking state",()=>{
 const source=readFileSync("src/app/kaizybot/page.tsx","utf8");
 assert.match(source,/fetch\("\/api\/bookings\?status=active&limit=1"/);
 assert.doesNotMatch(source,/\.from\(["']bookings["']\)/);
 assert.match(source,/You have no active bookings/);
 assert.match(source,/Could not check your booking status/);
});
