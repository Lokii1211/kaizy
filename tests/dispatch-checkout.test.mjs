// Run with node --test tests/dispatch-checkout.test.mjs. No credentials or external calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import crypto from 'node:crypto';

function load(path, modules, fetch = async () => { throw Error('Unexpected network access'); }, env={}) {
  const source = readFileSync(path, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports = {};
  Function('exports', 'require', 'fetch', 'process', outputText)(exports, name => {
    assert.ok(name in modules, name);
    return modules[name];
  }, fetch, { env });
  return exports;
}

const payment = { id: 'pay_1', order_id: 'order_1', status: 'captured', captured: true,
  amount: 12000, currency: 'INR', amount_refunded: 0 };
for (const change of [{}, { captured: false }, { amount: 11999 }, { amount_refunded: 100 }, { order_id: 'other' }, {currency:'USD'}]) {
  test('capture check ' + JSON.stringify(change), async () => {
    const api = load('src/lib/razorpay.ts', { crypto }, async () => Response.json({ ...payment, ...change }));
    assert.equal(await api.hasCapturedPayment('pay_1', 'order_1', 120), !Object.keys(change).length);
  });
}

async function run(path, options = {}) {
  const events = [];
  const booking = { id: 'b', hirer_id: 'h', worker_id: 'w', status: 'completed', total_amount: 120,
    payment_status: 'order_created', razorpay_order_id: 'order_1', ...options.booking };
  const db = {
    rpc: async () => ({ data: options.nearby ?? [], error: options.lookupError }),
    from(table) {
      events.push(table);
      return {
        eq(key, value) { if (this.writing) events.push([key, value]); return this; },
        is() { return this; }, select() { return this; },
        insert() { return table === 'jobs' ? this : { error: options.insertError }; },
        update() { this.writing = true; events.push('update'); return this; },
        single() { return { data: table === 'jobs' ? { id: 'job' } : booking }; },
        maybeSingle() { return this.writing ? { data: options.stale ? null : booking, error: options.saveError } : {}; }
      };
    }
  };
  const unavailable = () => Response.json({success:false}, {status:503});
  const notify = async () => events.push('notify');
  const route = load('src/app/api/' + path + '/route.ts', {
    'next/server': { NextResponse: Response },
    '@/lib/api-errors': { dbUnavailableIfUnconfigured: () => null, serviceUnavailable: unavailable, dbErrorResponse: unavailable },
    '@/lib/supabase': { getSupabase: () => db, supabaseAdmin: db },
    '@/lib/auth': { getUserFromRequest: async () => ({sub:'h',userType:'hirer'}) },
    '@/lib/push-server': { createNotification: notify, sendPushNotification: notify },
    '@/lib/whatsapp': { sendWhatsAppNotification: notify },
    '@/lib/razorpay': { getRazorpayMode: () => options.mode || 'live', isDummyOrderId: () => options.mode === 'dummy',
      createEscrowOrder: async () => ({orderId:'order_2'}), verifyPaymentSignature: () => true,
      hasCapturedPayment: async () => !options.pending },
  });
  const res = await (route.POST || route.PUT)({json:async () => ({bookingId:'b', orderId:'order_1',
    paymentId:'pay_1', signature:'mock', lat:0, lng:0, status:'confirmed', ...options.body})});
  return {status:res.status, body:await res.json(), events};
}

for (const path of ['payments/create-order','payments/verify','dispatch/status']) {
  for (const [option, status] of [['stale',409], ['saveError',503]]) {
    test(path + ' ' + option, async () => {
      const result = await run(path, {[option]:true});
      assert.equal(result.status,status);
      assert.equal(result.body.success,false);
      assert.ok(!result.events.includes('notify') && !result.events.includes('earnings'));
    });
  }
}
for (const mode of ['dummy','test','live']) {
  test(mode + ' earnings and notifications', async () => {
    const result = await run('payments/verify',{mode});
    assert.equal(result.status,200);
    assert.equal(result.events.includes('earnings'),mode === 'live');
    assert.equal(result.events.includes('notify'),mode === 'live');
    assert.ok(result.events.some(e => e[0] === 'payment_status' && e[1] === 'order_created'));
  });
}
test('pending capture does not update booking', async () => {
  const result = await run('payments/verify',{pending:true});
  assert.equal(result.status,409);
  assert.ok(!result.events.includes('update'));
});
test('invalid coordinates stop before database access', async () => {
  const result = await run('dispatch/sos',{body:{lat:null}});
  assert.equal(result.status,400);
  assert.deepEqual(result.events,[]);
});
test('no local worker does not trigger unrestricted fallback', async () => {
  const result = await run('dispatch/sos',{nearby:[{id:'w',distance_km:16}]});
  assert.equal(result.body.status,'no_workers');
  assert.ok(!result.events.includes('worker_profiles'));
});
for (const option of ['lookupError','insertError']) {
  test('SOS ' + option, async () => {
    const result = await run('dispatch/sos',{[option]:true,nearby:[{id:'w',distance_km:0}]});
    assert.equal(result.status,503);
    assert.ok(!result.events.includes('notify'));
    if(option === 'insertError') assert.ok(result.events.includes('job_alerts'));
  });
}
test('confirmation requires a completed booking', async () => {
  const result = await run('dispatch/status',{booking:{status:'working'}});
  assert.equal(result.status,409);
  assert.ok(!result.events.includes('update'));
});
test('status notification follows a successful save', async () => {
  const result = await run('dispatch/status');
  assert.equal(result.status,200);
  assert.ok(result.events.indexOf('notify') > result.events.indexOf('update'));
});

async function nearby(query, data = [], error = null) {
  const route = load('src/app/api/workers/nearby/route.ts', {
    'next/server': { NextResponse: Response },
    '@/lib/supabase': { getSupabase: () => ({ rpc: async () => ({ data, error }) }) },
  });
  return route.GET({url:'https://example.org/api/workers/nearby?' + query});
}
for (const query of ['','lat=&lng=78','lat=91&lng=80','lat=10&lng=181','lat=12abc&lng=78','lat=10&lng=78&radius=-1']) {
  test('nearby rejects invalid query ' + query, async () => {
    assert.equal((await nearby(query)).status,400);
  });
}
test('nearby reports RPC failure separately from no workers', async () => {
  assert.equal((await nearby('lat=13&lng=80',null,true)).status,503);
  assert.equal((await nearby('lat=13&lng=80')).status,200);
});
test('nearby honors distance, limit, zero distance and verification level', async () => {
  const worker = {id:'w',is_online:true,latitude:13,longitude:80,distance_km:0,verification_lvl:0};
  const res = await nearby('lat=13&lng=80&limit=1&radius=15', [
    {...worker,is_online:false}, {...worker,distance_km:16}, {...worker,latitude:null},
    worker, {...worker,id:'w2',distance_km:1},
  ]);
  const {data} = await res.json();
  assert.equal(data.total,2);
  assert.equal(data.workers.length,1);
  assert.equal(data.workers[0].distance,0);
  assert.equal(data.workers[0].verified,false);
});

for (const [lookup,status] of [[{data:{id:'legacy'}},409],[{error:{code:'DB'}},503]]) {
  test('signup never overwrites an existing account or ignores a failed lookup ' + status, async () => {
    const changes = [];
    const query = {
      select(){return this;}, in(){return this;}, limit(){return this;}, maybeSingle(){return lookup;},
      update(){changes.push('update');}, insert(){changes.push('insert');}
    };
    const api = load('src/app/api/auth/signup/route.ts', {
      'next/server':{NextResponse:Response}, '@/lib/auth':{},
      '@/lib/supabase':{getSupabase:()=>({from:()=>query})},
      '@/lib/otp':{normalizePhone: v=>v},
      '@/lib/password':{normalizeEmail: v=>v, isValidEmail:()=>true, validatePassword:()=>null},
      '@/lib/rateLimit':{rateLimits:{auth:()=>({allowed:true})},getClientIP:()=>''},
      '@/lib/api-errors':{isDbConfigured:()=>true, serviceUnavailable:()=>Response.json({}, {status:503})}
    });
    const result = await api.POST({json:async()=>({name:'Fixture',email:'fixture@example.invalid',phone:'9000000000'})});
    assert.equal(result.status,status);
    assert.deepEqual(changes,[]);
  });
}
for (const [count,error,status] of [[0,null,200],[5,null,200],[null,true,503]]) {
  test('online count ' + count + ' returns ' + status, async () => {
    const query = {select(){return this;},eq(){return {count,error};}};
    const api = load('src/app/api/workers/toggle/route.ts', {
      'next/server':{NextResponse:Response}, '@/lib/auth':{},
      '@/lib/supabase':{getSupabase:()=>({from:()=>query})}
    });
    const result = await api.GET();
    assert.equal(result.status,status);
    if(status === 200) assert.equal((await result.json()).data.onlineCount,count);
  });
}

const target='11111111-1111-4111-8111-111111111111';
const other='22222222-2222-4222-8222-222222222222';
async function dispatch(overrides={},fail='',role='hirer'){
  const writes=[], pushed=[];
  const db={
    rpc(name,params){
      assert.equal(name,"get_nearby_workers");
      assert.equal(params.user_lat,13.0827);
      return {data:[other,target].map(id=>({id,distance_km:2,avg_rating:4,eta_minutes:4})),error:fail==='lookup'};
    },
    from(table){
      return {
        insert(value){writes.push([table,value]);return this;},
        update(value){writes.push([table,value]);return this;},
        eq(){return this;},neq(){return this;},gte(){return this;},
        in(key,ids){return {data:ids.map(id=>({id,availability_days:fail==="closed"?["none"]:null}))};},
        lte(){return {count:fail==='busy'?1:0};},
        upsert(){return {error:fail==='session'};},
        select(){return table==='job_alerts'?{data:[{id:'alert',worker_id:target}],error:fail==='alert'}:this;},
        single(){return {data:{id:'job',name:'Customer'}};}
      };
    }
  };
  const api=load('src/app/api/jobs/create/route.ts',{
    'next/server':{NextResponse:Response},
    '@/lib/supabase':{supabaseAdmin:db,calculateJobPricing:async()=>({workerCharge:350})},
    '@/lib/auth':{getUserFromRequest:async()=>({sub:'customer',userType:role})},
    '@/lib/rateLimit':{rateLimits:{jobCreate:()=>({allowed:true})},getClientIP:()=>''},
    '@/lib/push-server':{createNotification:async id=>{pushed.push(id);}}
  });
  const response=await api.POST({json:async()=>({trade:'plumber',workerId:target,lat:13.0827,lng:80.2707,...overrides})});
  return {writes,pushed,status:response.status,result:await response.json()};
}
test('dispatch preserves service location, future slot and only the chosen worker',async()=>{
  const scheduledFor=new Date(Date.now()+86400000).toISOString();
  const {writes,pushed,status,result}=await dispatch({scheduledFor});
  assert.equal(status,200);
  assert.equal(result.data.workersNotified,1);
  assert.deepEqual(pushed,[target]);
  assert.equal(writes[0][1].scheduled_for,scheduledFor);
  assert.equal(writes[0][1].latitude,13.0827);
  assert.deepEqual(writes[1][1].map(row=>row.worker_id),[target]);
});
for(const [name,body,fail,role,expected] of [
  ['invalid coordinates',{lat:91},'','hirer',400],
  ['past date',{scheduledFor:'2000-01-01'},'','hirer',400],
  ['missing selection',{workerId:''},'','hirer',400],
  ['unavailable worker',{workerId:'33333333-3333-4333-8333-333333333333'},'','hirer',409],
  ['worker account',{},'','worker',403],
  ['lookup outage',{},'lookup','hirer',503],
  ['outside worker hours',{scheduledFor:new Date(Date.now()+86400000).toISOString()},'closed','hirer',409],
  ['slot conflict',{scheduledFor:new Date(Date.now()+86400000).toISOString()},'busy','hirer',409]
]){
  test('no dispatch on '+name,async()=>{
    const {status,writes,pushed}=await dispatch(body,fail,role);
    assert.equal(status,expected);
    assert.deepEqual(writes,[]);
    assert.deepEqual(pushed,[]);
  });
}
for(const failure of ['alert','session']){
  test('failed '+failure+' write cancels request without pushing',async()=>{
    const {status,writes,pushed}=await dispatch({},failure);
    assert.equal(status,503);
    assert.equal(writes.at(-1)[1].status,'cancelled');
    assert.deepEqual(pushed,[]);
  });
}
for(const found of [true,false]){
  test('cancel pending job checks owner and searching state, changed='+!found,async()=>{
    const filters=[];
    const query={update(){return this;},eq(k,v){filters.push([k,v]);return this;},select(){return this;},
      maybeSingle(){return {data:found?{id:'job'}:null};},in(){return this;}};
    const api=load('src/app/api/bookings/cancel/route.ts',{
      'next/server':{NextResponse:Response},'@/lib/supabase':{supabaseAdmin:{from:()=>query}},
      '@/lib/push-server':{},'@/lib/auth':{getUserFromRequest:async()=>({sub:'customer',userType:'hirer'})},
      '@/lib/rateLimit':{rateLimits:{booking:()=>({allowed:true})},getClientIP:()=>''}
    });
    const res=await api.POST({json:async()=>({jobId:'job'})});
    assert.equal(res.status,found?200:409);
    assert.deepEqual(filters.slice(0,3),[['id','job'],['hirer_id','customer'],['status','searching']]);
  });
}

const trackingModules=db=>({
  'next/server':{NextResponse:Response},
  '@/lib/supabase':{getSupabase:()=>db},
  '@/lib/auth':{getUserFromRequest:async cookies=>cookies.user},
  '@/lib/otp':{}
});
test('tracking start uses assigned destination and never returns the start code to a worker',async()=>{
  let written;
  const db={from(table){return {
    select(){return this;},eq(){return this;},upsert(row){written=row;return this;},
    maybeSingle(){return {data:table==='bookings'?{job_id:'job',status:'accepted',otp:'1234'}:{latitude:13,longitude:80}};},
    single(){return {data:{started_at:'now'}};}
  };}};
  const api=load('src/app/api/tracking/route.ts',trackingModules(db));
  const res=await api.POST({cookies:{user:{sub:'worker',userType:'worker'}},json:async()=>({
    action:'start',bookingId:'booking',workerLat:13.01,workerLng:80.01,destLat:11,destLng:77
  })});
  assert.equal(res.status,200);
  assert.equal(written.dest_lat,13);
  assert.equal(written.dest_lng,80);
  assert.equal((await res.json()).data.otp,undefined);
});
test('tracking read requires a session',async()=>{
  const api=load('src/app/api/tracking/route.ts',trackingModules({}));
  const response=await api.GET({url:'https://example.invalid/api/tracking?bookingId=b',cookies:{}});
  assert.equal(response.status,401);
});
test('tracking read requires participation',async()=>{
  const db={from(table){return {select(){return this;},eq(){return this;},single(){return {data:{worker_id:'w',hirer_id:'h'}};}};}};
  const api=load('src/app/api/tracking/route.ts',trackingModules(db));
  const response=await api.GET({url:'https://example.invalid/api/tracking?bookingId=b',cookies:{user:{sub:'other'}}});
  assert.equal(response.status,403);
});

test('public discovery limits location precision and query size', async () => {
  const res = await nearby('lat=11&lng=77',[{id:'fixture',is_online:true,latitude:11.012345,
    longitude:76.987654,distance_km:1.874,eta_minutes:7,upi_id:'private'}]);
  const {data:{workers:[w]}} = await res.json();
  assert.deepEqual([w.lat,w.lng,w.distance,w.distance_km,w.eta,w.eta_minutes],[11.01,76.99,2,2,10,10]);
  assert.equal(w.upi_id,undefined);
  for (const param of ['limit=101','radius=101']) assert.equal((await nearby('lat=11&lng=77&'+param)).status,400);
});

test("GPS proximity does not advance booking lifecycle and stale writes are scoped",async()=>{
 let write;const filters=[];
 const db={from(table){return {
  select(){return this;},eq(k,v){filters.push([table,k,v]);return this;},
  maybeSingle(){return {data:table==="bookings"?{status:"en_route"}:{id:"tracking"}};},
  single(){return {data:{status:"en_route",worker_lat:13,worker_lng:80,dest_lat:13,dest_lng:80,updated_at:"2026-12-28T00:00:00Z"}};},
  update(v){write=v;return this;}
 };}};
 const api=load('src/app/api/tracking/route.ts',trackingModules(db));
 const req=speed=>({cookies:{user:{sub:"worker",userType:"worker"}},json:async()=>({action:"update",bookingId:"b",lat:13,lng:80,speed})});
 assert.equal((await api.POST(req(-1))).status,400);
 const res=await api.POST(req(0));assert.equal(res.status,200);
 assert.equal(write.status,"en_route");assert.equal((await res.json()).data.arrived,true);
 assert.ok(filters.some(([table,k,v])=>table==="tracking_sessions"&&k==="worker_id"&&v==="worker"));
 assert.ok(filters.some(([table,k])=>table==="tracking_sessions"&&k==="updated_at"));
});

test("unknown Razorpay key prefix fails closed without calling provider",async()=>{
 const api=load("src/lib/razorpay.ts",{crypto},async()=>{throw Error("Unexpected network");},{NODE_ENV:"production",RAZORPAY_KEY_ID:"invalid_fixture",RAZORPAY_KEY_SECRET:"fixture"});
 assert.equal(api.getRazorpayMode(),"unconfigured");
 assert.equal(api.verifyPaymentSignature({razorpay_order_id:"order_fixture",razorpay_payment_id:"pay_fixture",razorpay_signature:crypto.createHmac("sha256","fixture").update("order_fixture|pay_fixture").digest("hex")}),false);
 await assert.rejects(api.createEscrowOrder({bookingId:"fixture",amount:100,workerName:"Test",hirerName:"Test",description:"Test"}),/not configured/);
});
