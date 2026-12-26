import { NextRequest, NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getUserFromRequest } from "@/lib/auth";
import { createNotification } from "@/lib/push-server";

import { dbUnavailableIfUnconfigured, serviceUnavailable } from "@/lib/api-errors";

const SOS_FALLBACK =
  "Emergency dispatch is temporarily unavailable. If this is a life-threatening emergency, call 112 now. Otherwise please try again in a moment.";

// ═══════════════════════════════════════════════════════
// POST /api/dispatch/sos
// Ultra-fast SOS Dispatch Engine (Sub-3s Execution)
// ═══════════════════════════════════════════════════════

const tradeMap: Record<string, string> = {
  power_failure: "electrician",
  switchboard_sparking: "electrician",
  fan_smoke: "electrician",
  pipe_burst: "plumber",
  water_leakage: "plumber",
  drain_overflow: "plumber",
  vehicle_breakdown: "mechanic",
  battery_dead: "mechanic",
  tyre_puncture: "mechanic",
  ac_emergency: "ac_repair",
  ac_gas_leak: "ac_repair",
  lock_broken: "locksmith",
  lockout: "locksmith",
};

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const {
      lat,
      lng,
      address = "Emergency Location",
      problemType = "power_failure",
      workerId = null,
      requestId,
    } = body;

    if(requestId!==undefined&&(typeof requestId!=="string"||! /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)))return NextResponse.json({success:false,error:"Invalid request ID"},{status:400});
    if(typeof address!=="string"||!address.trim()||address.length>500)return NextResponse.json({success:false,error:"Enter a service address"},{status:400});
    // 1. Validate request
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180) {
      return NextResponse.json(
        { success: false, error: "Valid latitude and longitude are required" },
        { status: 400 }
      );
    }

    const jwt = await getUserFromRequest(req.cookies);
    if (!jwt?.sub) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }
    if(jwt.userType!=="hirer")return NextResponse.json({success:false,error:"Customer required"},{status:403});
    const hirerId = jwt.sub;
    const unavailable = dbUnavailableIfUnconfigured(SOS_FALLBACK);
    if (unavailable) return unavailable;
    const supabase = getSupabase();

    async function existingRequest(){
      if(!requestId)return null;
      const {data,error}=await supabase.from("jobs").select("id,hirer_id,status,job_type,expires_at").eq("id",requestId).maybeSingle();
      if(error)return serviceUnavailable(SOS_FALLBACK);
      if(!data)return null;
      if(data.hirer_id!==hirerId||data.job_type!=="sos")return NextResponse.json({success:false,error:"Request ID conflict"},{status:409});
      return NextResponse.json({success:true,jobId:data.id,status:data.status,expiresAt:data.expires_at,reused:true});
    }
    const existing=await existingRequest();if(existing)return existing;

    // 2. Map problemType to trade
    const trade = tradeMap[problemType];
    if(typeof trade!=="string" || !/^[a-z0-9_ -]{1,60}$/i.test(trade) || typeof problemType!=="string" || (body.trade!=null&&body.trade!==trade)) return NextResponse.json({success:false,error:"Choose a service"},{status:400});

    // 3. Get emergency pricing
    const { data: pricingData } = await supabase
      .from("market_pricing")
      .select("*")
      .eq("problem_type", problemType)
      .maybeSingle();

    const estimatedPrice = pricingData?.price_min ? Math.round(Number(pricingData.price_min) * 1.25) : 350;
    const expiresAt = new Date(Date.now() + 45000).toISOString();

    // 4. Find nearby online workers (radius 15km for SOS)
    const { data: rpcWorkers, error: lookupError } = await supabase.rpc("get_nearby_workers", {
      user_lat: lat,
      user_lng: lng,
      trade_filter: trade,
      radius_km: 15,
    });

    if (lookupError || !Array.isArray(rpcWorkers)) return serviceUnavailable(SOS_FALLBACK);
    type Candidate = { id: string; distance_km: number; starting_price?: number; is_online?: boolean };
    let targetWorkers = (rpcWorkers as Candidate[]).filter(w =>
      w?.id && w.is_online !== false && w.distance_km != null &&
      Number.isFinite(Number(w.distance_km)) && Number(w.distance_km) >= 0 && Number(w.distance_km) <= 15
    ).sort((a, b) => a.distance_km - b.distance_km);

    targetWorkers=Array.from(new Map(targetWorkers.map(w=>[w.id,w])).values());
    // If a specific worker was pre-selected, prioritize them
    if (workerId) {
      const specific = targetWorkers.find((w: { id: string }) => w.id === workerId);
      if (specific) {
        targetWorkers = [specific, ...targetWorkers.filter((w: { id: string }) => w.id !== workerId)];
      }
    }

    // 5. Create Job Record
    const { data: job, error: jobError } = await supabase
      .from("jobs")
      .insert({
        ...(requestId?{id:requestId}:{}),
        hirer_id: hirerId,
        trade,
        problem_type: problemType,
        description: `EMERGENCY SOS: ${problemType.replace(/_/g, " ")}`,
        latitude: lat,
        longitude: lng,
        address,
        job_type: "sos",
        urgency: "emergency",
        status: "searching",
        estimated_price: estimatedPrice,
        expires_at: expiresAt,
        created_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (jobError || !job) {
      if(requestId&&jobError?.code==="23505"){const concurrent=await existingRequest();if(concurrent)return concurrent;}
      console.error("[dispatch/sos create job error]", jobError);
      return serviceUnavailable(SOS_FALLBACK);
    }

    // 6. Handle no workers available
    if (targetWorkers.length === 0) {
      const { error } = await supabase.from("jobs").update({ status: "no_workers" }).eq("id", job.id);
      if (error) return serviceUnavailable(SOS_FALLBACK);
      return NextResponse.json({
        success: true,
        status: "no_workers",
        jobId: job.id,
        workersNotified: 0,
      });
    }

    // 7. Calculate visit charge by distance
    const nearestDist = targetWorkers[0].distance_km;
    let visitCharge = 49;
    if (nearestDist > 7) visitCharge = 119;
    else if (nearestDist >= 3) visitCharge = 79;

    // 8. INSERT job_alerts for all workers in parallel
    const alertRows = targetWorkers.map((w: { id: string; distance_km?: number; starting_price?: number }) => ({
      job_id: job.id,
      worker_id: w.id,
      distance_km: w.distance_km ?? nearestDist,
      payout_amount: w.starting_price ? Math.round(Number(w.starting_price)*1.25) : estimatedPrice,
      expires_at: expiresAt,
      status: "pending",
      created_at: new Date().toISOString(),
    }));

    const { error: alertError } = await supabase.from("job_alerts").insert(alertRows);
    if (alertError) {
      // Do not leave a failed dispatch searching when no alerts were saved.
      await supabase.from("jobs").update({ status: "no_workers" }).eq("id", job.id).eq("status", "searching");
      return serviceUnavailable(SOS_FALLBACK);
    }

    // Deliver in parallel before the serverless request ends. The alert row remains
    // actionable even when a worker has not opted into browser push.
    await Promise.allSettled(alertRows.map(a=>createNotification(
      a.worker_id,"JOB_ALERT","🚨 SOS · "+trade.replaceAll("_"," "),
      "Nearby urgent job. Open Kaizy to respond before the request expires.",
      {jobId:job.id,url:"/dashboard/worker",emergency:true}
    )));

    // 11. Return response
    return NextResponse.json({
      success: true,
      jobId: job.id,
      status: "searching",
      workersNotified: alertRows.length,
      workersAlerted:alertRows.length,
      expiresAt,
      estimatedWait: 45,
      visitCharge,
    });
  } catch (error) {
    console.error("[dispatch/sos error]", error);
    // Safety path: never a bare 500 — always the fallback guidance.
    return serviceUnavailable(SOS_FALLBACK);
  }
}
