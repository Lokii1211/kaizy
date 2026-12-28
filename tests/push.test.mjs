import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";
import vm from "node:vm";
function load(path,imports={},env={}){
  const compiled=ts.transpileModule(readFileSync("src/"+path+".ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}});
  const result={};
  Function("exports","require","process",compiled.outputText)(result,key=>{
    assert.ok(Object.hasOwn(imports,key),"Unmocked dependency "+key);
    return imports[key];
  },{env});
  return result;
}
const validation=load("lib/push-subscription");
const subscription={endpoint:"https://fcm.googleapis.com/fcm/send/fixture",keys:{p256dh:"A".repeat(87),auth:"A".repeat(22)}};
test("push subscriptions reject arbitrary hosts, auth URL, malformed keys and non-HTTPS",()=>{
  assert.deepEqual(validation.parseBrowserSubscription(subscription),subscription);
  for(const endpoint of ["https://fcm.googleapis.com.evil.invalid/x","https://user@fcm.googleapis.com/x","http://fcm.googleapis.com/x","https://127.0.0.1/x","https://fcm.googleapis.com:444/x"])assert.equal(validation.parseBrowserSubscription({...subscription,endpoint}),null);
  assert.equal(validation.parseBrowserSubscription({...subscription,keys:{auth:"x",p256dh:"y"}}),null);
});
for(const status of [201,410,503])test("push delivery fixture "+status+" only clears expired device token",async()=>{
  const filters=[],sent=[],writes=[];
  const token=JSON.stringify(subscription);
  const db={from(table){return {select(){return this;},eq(k,v){filters.push([k,v]);return this;},single(){return {data:{fcm_token:token}};},update(v){writes.push(v);return this;},insert(v){writes.push({table,...v});return this;}};}};
  const provider={setVapidDetails(){},async sendNotification(destination,payload,options){sent.push({destination,payload:JSON.parse(payload),options});if(status!==201)throw Object.assign(new Error("fixture"),{statusCode:status});}};
  const api=load("lib/push-server",{"server-only":{},"./supabase":{supabaseAdmin:db},"./push-subscription":validation,"web-push":provider},{VAPID_PUBLIC_KEY:"fixture",VAPID_PRIVATE_KEY:"fixture",VAPID_SUBJECT:"mailto:fixture@example.invalid"});
  await api.createNotification("worker","JOB_ALERT","SOS","Open Kaizy",{url:"/dashboard/worker"});
  assert.equal(writes[0].user_id,"worker");
  assert.equal(sent[0].options.TTL,40);
  assert.equal(sent[0].payload.url,"/dashboard/worker");
  assert.equal(writes.length,status===410?2:1);
  if(status===410)assert.ok(filters.some(([k,v])=>k==="fcm_token"&&v===token));
});
test("decline an alert only for its authenticated worker and while pending",async()=>{
  const filters=[];let update;
  const db={from(){return {update(v){update=v;return this;},eq(k,v){filters.push([k,v]);return this;},gt(k,v){filters.push([k,v]);return this;},select(){return this;},maybeSingle(){return {data:{id:"a"}};}};}};
  const imports={"next/server":{NextResponse:{json:Response.json}},"@/lib/supabase":{getSupabase:()=>db},"@/lib/auth":{getUserFromRequest:async()=>({sub:"w",userType:"worker"})}};
  const api=load("app/api/workers/alerts/route",imports);
  const response=await api.PATCH({json:async()=>({alertId:"a"}),cookies:{}});
  assert.equal(response.status,200);
  assert.deepEqual(update,{status:"declined"});
  assert.ok(filters.some(([k,v])=>k==="worker_id"&&v==="w"));
  assert.ok(filters.some(([k,v])=>k==="status"&&v==="pending"));
  assert.ok(filters.some(([k])=>k==="expires_at"));
  imports["@/lib/auth"].getUserFromRequest=async()=>({sub:"h",userType:"hirer"});
  assert.equal((await api.PATCH({json:async()=>({alertId:"a"}),cookies:{}})).status,403);
});
test("service worker notification click stays on Kaizy origin",async()=>{
  const handlers={},opened=[];
  const clients={matchAll:async()=>[],openWindow:async url=>opened.push(url)};
  vm.runInNewContext(readFileSync("public/sw.js","utf8"),{URL,clients,self:{location:{origin:"https://kaizy.example"},addEventListener:(name,handler)=>{handlers[name]=handler;}},console});
  for(const [url,expected] of [["/dashboard/worker","https://kaizy.example/dashboard/worker"],["https://external.invalid","https://kaizy.example/"]]){
    let pending;
    handlers.notificationclick({notification:{data:{url},close(){}},waitUntil:p=>{pending=p;}});
    await pending;
    assert.equal(opened.pop(),expected);
  }
});
test("device diagnostics never send to another device or account",async()=>{
 const sent=[];
 const api=load("app/api/notifications/device/route",{
  "next/server":{NextResponse:Response},
  "@/lib/auth":{getUserFromRequest:async cookies=>cookies.user},
  "@/lib/supabase":{supabaseAdmin:{from(){return {select(){return this;},eq(k,v){assert.equal(v,"owner");return this;},maybeSingle(){return {data:{fcm_token:JSON.stringify(subscription)}};}};}}},
  "@/lib/push-subscription":validation,
  "@/lib/push-server":{pushConfigured:()=>true,sendPushNotification:async(...args)=>{sent.push(args);return "accepted";}},
  "@/lib/rateLimit":{checkRateLimit:()=>({allowed:true})}
 });
 const req=(action,endpoint,user={sub:"owner"})=>({cookies:{user},json:async()=>({action,endpoint})});
 const unauth=await api.POST(req("test",subscription.endpoint,null));assert.equal(unauth.status,401);
 const status=await api.POST(req("status",""));assert.deepEqual(await status.json(),{success:true,configured:true,registered:false,anotherDevice:true});
 assert.equal((await api.POST(req("test","https://fcm.googleapis.com/other"))).status,409);
 assert.equal(sent.length,0);
 const result=await api.POST(req("test",subscription.endpoint));assert.equal(result.status,200);
 assert.equal(sent[0][0],"owner");assert.equal(sent[0][4],subscription.endpoint);
});
test("provider failure is reported and test requires matching endpoint",async()=>{
 const provider={setVapidDetails(){},async sendNotification(){throw Object.assign(Error("fixture"),{statusCode:503});}};
 const api=load("lib/push-server",{"server-only":{},"./supabase":{supabaseAdmin:{from(){return {select(){return this;},eq(){return this;},single(){return {data:{fcm_token:JSON.stringify(subscription)}};}};}}},"./push-subscription":validation,"web-push":provider},{VAPID_PUBLIC_KEY:"fixture",VAPID_PRIVATE_KEY:"fixture",VAPID_SUBJECT:"mailto:fixture@example.invalid"});
 assert.equal(await api.sendPushNotification("w","Test","Test","/", "wrong"),"wrong_device");
 assert.equal(await api.sendPushNotification("w","Test","Test","/", subscription.endpoint),"delivery_failed");
});
