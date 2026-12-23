import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin, calculateJobPricing } from '@/lib/supabase';
import { createNotification } from '@/lib/push-server';
import { getUserFromRequest } from '@/lib/auth';
import { rateLimits, getClientIP } from '@/lib/rateLimit';

// ═══════════════════════════════════════
// POST /api/jobs/create
// Create real job → find workers → dispatch alerts
// Rapido-style 45-second countdown
// ═══════════════════════════════════════

export async function POST(req: NextRequest) {
  try {
    // Rate limit: 10 job creations per minute per IP
    const ip = getClientIP(req.headers);
    const rl = rateLimits.jobCreate(ip);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many requests. Please wait a moment.' },
        { status: 429, headers: { 'Retry-After': String(Math.ceil(rl.retryAfterMs / 1000)) } }
      );
    }

    const jwtPayload = await getUserFromRequest(req.cookies);
    if (!jwtPayload?.sub) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    if (jwtPayload.userType !== "hirer") return NextResponse.json({success:false,error:"Customer account required"},{status:403});
    const hirerId = jwtPayload.sub;

    const body = await req.json();
    const { workerId, trade, problemType, lat, lng, address, description, isEmergency, scheduledFor } = body;

    // Validate scheduled time if provided (must be in the future, within 7 days)
    let scheduledDate: Date | null = null;
    if (scheduledFor) {
      scheduledDate = new Date(scheduledFor);
      const now = Date.now();
      if (isNaN(scheduledDate.getTime()) || scheduledDate.getTime() <= now || scheduledDate.getTime() > now + 7 * 24 * 60 * 60 * 1000) {
        return NextResponse.json({ success: false, error: 'Invalid scheduled time' }, { status: 400 });
      }
    }

    if (typeof trade !== "string" || !/^[a-z0-9_ -]{1,60}$/i.test(trade) || !trade.trim() ||
        !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat)>90 || Math.abs(lng)>180 || (!lat && !lng) ||
        (workerId !== undefined && (typeof workerId !== "string" || !/^[a-f0-9-]{36}$/i.test(workerId)))) {
      return NextResponse.json({ success: false, error: 'Trade, latitude, longitude required' }, { status: 400 });
    }

    // Match the same active, available workers returned by discovery.
    const {data: nearby,error: searchError} = await supabaseAdmin.rpc("get_nearby_workers", {
      user_lat:lat, user_lng:lng, trade_filter:trade.trim().toLowerCase(), radius_km:isEmergency?15:10
    });
    if (searchError || !Array.isArray(nearby)) return NextResponse.json({success:false,error:"Worker lookup unavailable"},{status:503});
    type Candidate = {id:string;name:string;distance_km:number;avg_rating:number;eta_minutes:number};
    const workers=(nearby as Candidate[]).filter(w=>!workerId || w.id===workerId)
      .slice(0,isEmergency?10:5).map(w=>({...w,distance:Number(w.distance_km),eta:w.eta_minutes}));
    if (workerId && !workers.length) return NextResponse.json({success:false,error:"This worker is unavailable here. Choose another worker."},{status:409});
    if(scheduledDate && workers.length){
      const {data:hours,error}=await supabaseAdmin.from("worker_profiles")
        .select("id,availability_days,available_from,available_to,night_available").in("id",workers.map(w=>w.id));
      if(error || !hours)return NextResponse.json({success:false,error:"Schedule unavailable"},{status:503});
      const local=new Date(scheduledDate.getTime()+19800000);
      const day=["sun","mon","tue","wed","thu","fri","sat"][local.getUTCDay()];
      const hhmm=local.toISOString().slice(11,16);
      for(let i=workers.length-1;i>=0;i--){
        const profile=hours.find(h=>h.id===workers[i].id);
        const from=profile?.available_from?.slice(0,5)||"00:00",to=profile?.available_to?.slice(0,5)||"24:00";
        const open=from<=to?hhmm>=from && hhmm<to:hhmm>=from || hhmm<to;
        if(!profile || (profile.availability_days?.length && !profile.availability_days.some((value:string)=>value.toLowerCase()===day))
           || (!open && !(profile.night_available && (hhmm>="20:00"||hhmm<"06:00"))))workers.splice(i,1);
      }
      if(!workers.length)return NextResponse.json({success:false,error:"Outside available hours. Choose another time or worker."},{status:409});
    }
    if (workerId && scheduledDate) {
      const time = scheduledDate.getTime();
      const {count,error} = await supabaseAdmin.from("bookings").select("id",{count:"exact",head:true})
        .eq("worker_id",workerId).neq("status","cancelled")
        .gte("scheduled_for",new Date(time-7200000).toISOString()).lte("scheduled_for",new Date(time+7200000).toISOString());
      if (error || count == null) return NextResponse.json({success:false,error:"Could not check availability"},{status:503});
      if (count) return NextResponse.json({success:false,error:"Choose another time. This slot is unavailable."},{status:409});
    }

    // Calculate pricing
    const pricing = await calculateJobPricing(trade, problemType || 'general', 0, isEmergency);

    // Create job in database
    const { data: job, error: jobError } = await supabaseAdmin
      .from('jobs')
      .insert({
        hirer_id: hirerId,
        trade: trade.toLowerCase(),
        problem_type: problemType || 'general',
        description: description || '',
        latitude: lat,
        longitude: lng,
        address: address || 'Location detected via GPS',
        urgency: isEmergency ? 'emergency' : 'normal',
        job_type: isEmergency ? 'emergency' : scheduledDate ? 'scheduled' : 'instant',
        scheduled_for: scheduledDate ? scheduledDate.toISOString() : null,
        estimated_price: pricing.workerCharge,
        expires_at:new Date(Date.now()+60000).toISOString(),
        status: 'searching',
      })
      .select()
      .single();

    if (jobError || !job) {
      console.error('[job create error]', jobError);
      return NextResponse.json({ success: false, error: 'Failed to create job' }, { status: 500 });
    }

    if (workers.length === 0) {
      await supabaseAdmin.from('jobs').update({ status: 'no_workers' }).eq('id', job.id);
      return NextResponse.json({
        success: true,
        data: {
          jobId: job.id,
          status: 'no_workers',
          workersNotified: 0,
          pricing,
          message: 'No workers available nearby. Try again in a few minutes.',
        },
      });
    }

    // Step 1: Create dispatch_session (required by job_alerts FK)
    const sessionExpiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    let hirerName = '';
    if (hirerId) {
      const { data: hirerUser } = await supabaseAdmin.from('users').select('name').eq('id', hirerId).single();
      hirerName = hirerUser?.name || '';
    }
    const {error:sessionError} = await supabaseAdmin.from('dispatch_sessions').upsert({
      job_id: job.id,
      trade: trade.toLowerCase(),
      urgency: isEmergency ? 'emergency' : 'normal',
      estimated_price: pricing.workerCharge,
      hirer_lat: lat,
      hirer_lng: lng,
      hirer_name: hirerName,
      address: address || '',
      round: 1,
      price_bump: 0,
      status: 'searching',
      accepted_by: null,
      created_at: new Date().toISOString(),
      expires_at: sessionExpiresAt,
    }, { onConflict: 'job_id' });

    async function failDispatch() {
      await supabaseAdmin.from("jobs").update({status:"cancelled"}).eq("id",job.id).eq("status","searching");
      return NextResponse.json({success:false,error:"Unable to send request. Please try again."},{status:503});
    }
    if (sessionError) return failDispatch();

    // Step 2: Insert job_alerts with correct column names (round, not dispatch_round)
    const expiresAt = new Date(Date.now() + 45000).toISOString();
    const { data: insertedAlerts, error: alertError } = await supabaseAdmin
      .from('job_alerts')
      .insert(workers.map((w) => ({
        job_id: job.id,
        worker_id: w.id,
        distance_km: w.distance,
        payout_amount: pricing.workerCharge,
        status: 'pending' as const,
        round: 1,
        expires_at: expiresAt,
      })))
      .select('id, worker_id');

    if (alertError || insertedAlerts?.length !== workers.length) return failDispatch();
    const alertIdMap: Record<string, string> = {};
    for (const a of insertedAlerts || []) {
      alertIdMap[a.worker_id] = a.id;
    }

    // Step 3: Send push notification to each worker (include alertId so they can accept from notification)
    for (const w of workers) {
      await createNotification(
        w.id,
        'JOB_ALERT',
        scheduledDate?"📅 Scheduled job · "+scheduledDate.toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})+" IST":`${isEmergency ? '🆘 EMERGENCY' : '🔔 New Job'} · ₹${pricing.workerCharge}`,
        `${trade} · ${w.distance}km away · ${problemType || 'General help'}`,
        { url:"/dashboard/worker", jobId: job.id, alertId: alertIdMap[w.id], trade, distance: w.distance, earnings: pricing.workerCharge }
      ).catch(() => console.warn("Push delivery unavailable"));
    }

    return NextResponse.json({
      success: true,
      data: {
        jobId: job.id,
        status: 'searching',
        workersNotified: workers.length,
        pricing,
        expiresAt,
        workers: workers.map(w => ({
          id: w.id, name: w.name, distance: w.distance,
          rating: Number(w.avg_rating), eta: w.eta,
        })),
        message: `${workers.length} workers notified. They have 45 seconds to respond.`,
      },
    });
  } catch (error) {
    console.error('[jobs/create error]', error);
    return NextResponse.json({ success: false, error: 'Failed to create job' }, { status: 500 });
  }
}
