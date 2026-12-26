import {createNotification} from "@/lib/push-server";
import { NextRequest, NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getUserFromRequest } from "@/lib/auth";
import { dbUnavailableIfUnconfigured, dbErrorResponse, serviceUnavailable } from "@/lib/api-errors";

// ═══════════════════════════════════════════════════════
// POST /api/dispatch/expand
// Expands dispatch search radius to 15km if no captain accepted
// ═══════════════════════════════════════════════════════

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { jobId } = body;

    if (!jobId) {
      return NextResponse.json({ success: false, error: "jobId required" }, { status: 400 });
    }
    const jwt = await getUserFromRequest(req.cookies);
    if (!jwt?.sub) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }
    const unavailable = dbUnavailableIfUnconfigured("Dispatch is temporarily unavailable. Please try again shortly.");
    if (unavailable) return unavailable;

    const supabase = getSupabase();

    // 1. Fetch Job
    const { data: job, error: jobError } = await supabase
      .from("jobs")
      .select("*")
      .eq("id", jobId)
      .single();

    if(jobError && jobError.code!=="PGRST116")return serviceUnavailable("Could not check search.");
    if (!job) {
      return NextResponse.json({ success: false, error: "Job not found" }, { status: 404 });
    }
    if (job.hirer_id !== jwt.sub) {
      return NextResponse.json({ success: false, error: "Forbidden: only the job customer can expand the search" }, { status: 403 });
    }

    if (job.job_type!=="sos")return NextResponse.json({success:false,error:"Only SOS searches can expand"},{status:409});
    // 2. Fetch existing alerted worker IDs
    const { data: existingAlerts,error:existingError } = await supabase
      .from("job_alerts")
      .select("worker_id")
      .eq("job_id", jobId);

    if(existingError)return serviceUnavailable("Could not check previous alerts.");
    const alreadyAlerted = new Set((existingAlerts || []).map(a => a.worker_id));

    // 3. Query wider radius (15km)
    if (job.latitude == null || job.longitude == null || job.status !== "searching") {
      return NextResponse.json({success:false,error:"No active search with a valid location"}, {status:409});
    }
    if(!job.expires_at || Date.parse(job.expires_at)>Date.now())return NextResponse.json({success:false,error:"Wait for the current search to expire"},{status:409});
    const { data: widerWorkers, error: searchError } = await supabase.rpc("get_nearby_workers", {
      user_lat: Number(job.latitude),
      user_lng: Number(job.longitude),
      trade_filter: job.trade,
      radius_km: 15,
    });

    if (searchError||!Array.isArray(widerWorkers)) return serviceUnavailable("Nearby search is temporarily unavailable.");
    const newCandidates = Array.from(new Map((widerWorkers||[]).filter((w:{id:string;distance_km:number;is_online?:boolean})=>w?.id&&w.is_online!==false&&w.distance_km!=null&&Number.isFinite(Number(w.distance_km))&&Number(w.distance_km)>=0&&Number(w.distance_km)<=15&&!alreadyAlerted.has(w.id)).map(w=>[w.id,w])).values()) as {id:string;distance_km:number;starting_price?:number}[];

    if (newCandidates.length === 0) {
      return NextResponse.json({
        success: true,
        newlyNotified: 0,
        totalNotified: alreadyAlerted.size,
        message: "No additional captains found in 15km radius",
      });
    }

    const newExpiresAt = new Date(Date.now() + 45000).toISOString();

    const newAlerts = newCandidates.slice(0, 5).map((w: { id: string; distance_km?: number; starting_price?: number }) => ({
      job_id: jobId,
      worker_id: w.id,
      distance_km: w.distance_km ?? 0,
      payout_amount: Math.round(Number(w.starting_price || 350) * 1.3),
      expires_at: newExpiresAt,
      status: "pending",
      created_at: new Date().toISOString(),
    }));

    // Claim the next search window only once, even with concurrent retries.
    const {data:active,error:updateError}=await supabase.from("jobs").update({ expires_at: newExpiresAt }).eq("id",jobId).eq("status","searching").eq("expires_at",job.expires_at).select("id").maybeSingle();
    if(updateError)return serviceUnavailable("Could not extend search.");
    if(!active)return NextResponse.json({success:false,error:"Search has already changed"},{status:409});
    const { error: insertError } = await supabase.from("job_alerts").insert(newAlerts);
    if (insertError) {
      console.error("[dispatch/expand insert error]", insertError);
      await supabase.from("jobs").update({expires_at:job.expires_at}).eq("id",jobId).eq("status","searching").eq("expires_at",newExpiresAt);
      return serviceUnavailable("Could not alert more workers. Please try again.");
    }
    await Promise.allSettled(newAlerts.map((a:{worker_id:string})=>createNotification(a.worker_id,"JOB_ALERT","SOS · Nearby request","Open Kaizy to respond before the alert expires.",{jobId,url:"/dashboard/worker",emergency:true})));

    return NextResponse.json({
      success: true,
      newlyNotified: newAlerts.length,
      totalNotified: alreadyAlerted.size + newAlerts.length,
      expiresAt: newExpiresAt,
    });
  } catch (error) {
    console.error("[dispatch/expand error]", error);
    return dbErrorResponse(error, "Expansion failed. Please try again.");
  }
}
