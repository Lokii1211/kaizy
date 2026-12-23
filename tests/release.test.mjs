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
  const db={from(){return {select(){return this;},eq(){return this;},maybeSingle(){return {data:row};}};},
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
  const res=await login.POST(req(data));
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
