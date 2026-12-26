import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);
const module={exports:{}};
const js=ts.transpileModule(fs.readFileSync(new URL("../src/lib/booking-view.ts",import.meta.url),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
new Function("module","exports","require",js)(module,module.exports,require);
const {matchesBooking,bookingAction,bookingDate,bookingStatusLabel,activeStatuses}=module.exports;
test("scheduled, travelling, arrived and quotation jobs stay visible",()=>{
 for(const status of activeStatuses){assert.equal(matchesBooking(status,"active"),true);assert.equal(matchesBooking(status,"completed"),false);}
});
test("terminal states do not navigate to active work or open invalid payment",()=>{
 for(const status of ["cancelled","refunded","unexpected"]){assert.equal(bookingAction("b",status,true),null);assert.equal(matchesBooking(status,"active"),false);}
 for(const status of ["completed","confirmed","paid"])assert.equal(bookingAction("b",status,false),"/kaizypay?bookingId=b");
});
test("active booking links are role-specific with encoded identifiers",()=>{
 assert.equal(bookingAction("a/b","scheduled",true),"/active-job?bookingId=a%2Fb");
 assert.equal(bookingAction("a/b","arrived",false),"/tracking?bookingId=a%2Fb");
});
test("Tamil status and IST scheduled time",()=>{
 assert.equal(bookingStatusLabel("scheduled",true),"முன்பதிவு");
 assert.match(bookingDate("2026-12-27T12:30:00Z",false),/6:00\s*pm/i);
 assert.equal(bookingDate("bad",false),"—");
});
test("list API enforces role-specific access, review ownership and active filters",async()=>{
 const source=ts.transpileModule(fs.readFileSync(new URL("../src/app/api/bookings/route.ts",import.meta.url),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 for(const role of ["worker","hirer"]){
  const calls=[];
  function query(name){
    const q={select(){return q},order(){return q},limit(n){calls.push(["limit",n]);return q},eq(k,v){calls.push(["eq",k,v]);return q},in(k,v){calls.push(["in",k,v]);return q},then(resolve){resolve({data:name==="bookings"?[{id:"b",status:"completed",jobs:{trade:"plumber",description:"Fixture"}}]:[{booking_id:"b"}],error:null})}};return q;
  }
  const out={};
  const deps={"next/server":{NextResponse:{json:(v,o)=>Response.json(v,o)}},"@/lib/supabase":{getSupabase:()=>({from:name=>{calls.push(["table",name]);return query(name)}})},"@/lib/auth":{getUserFromRequest:async()=>({sub:"fixture",userType:role})},"@/lib/booking-view":module.exports};
  new Function("exports","require",source)(out,key=>deps[key]);
  const res=await out.GET({url:"https://example.invalid/api/bookings?status=active&limit=-3",cookies:{}});
  assert.equal(res.status,200);assert.equal((await res.json()).data[0].has_review,true);
  assert.ok(calls.some(x=>x[0]==="eq"&&x[1]===(role==="worker"?"worker_id":"hirer_id")&&x[2]==="fixture"));
  assert.ok(calls.some(x=>x[0]==="table"&&x[1]===(role==="worker"?"hirer_reviews":"reviews")));
  assert.ok(calls.some(x=>x[0]==="in"&&x[1]==="status"&&x[2].includes("scheduled")));
  assert.ok(calls.some(x=>x[0]==="limit"&&x[1]===1));
 }
});
