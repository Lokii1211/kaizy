import { NextRequest, NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getUserFromRequest } from "@/lib/auth";

// ═══════════════════════════════════════════════════════
// GET /api/workers/alerts
// Returns pending job alerts for the authenticated worker.
// Workers poll this every 2s to receive new job assignments.
// ═══════════════════════════════════════════════════════

export async function GET(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req.cookies);
    if (!user) return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    if (user.userType !== "worker") return NextResponse.json({ success: false, error: "Workers only" }, { status: 403 });

    const workerId = user.sub;
    const supabase = getSupabase();

    // Check if worker is locked due to unpaid cash commission (R-03 defense)
    const { data: unpaidCommissions,error:commissionError } = await supabase
      .from("commissions")
      .select("amount")
      .eq("worker_id", workerId)
      .eq("status", "pending");

    if(commissionError)return NextResponse.json({success:false,error:"Could not check commission status"},{status:503});
    const totalPending = (unpaidCommissions || []).reduce((sum, c) => sum + Number(c.amount || 0), 0);
    if (totalPending >= 200) {
      return NextResponse.json({
        success: true,
        data: null,
        locked: true,
        lockReason: `Pending commission ₹${totalPending} exceeds ₹200 limit. Please clear dues via UPI to receive new job alerts.`,
        pendingAmount: totalPending,
      });
    }

    // Fetch pending job alerts for this worker that haven't expired
    const { data: alerts, error } = await supabase
      .from("job_alerts")
      .select(`
        id,
        job_id,
        status,
        round,payout_amount,
        expires_at,
        jobs!inner (
          scheduled_for,
          id,
          trade,
          problem_type,
          description,
          address,
          latitude,
          longitude,
          urgency,
          estimated_price,
          hirer_id,
          users:hirer_id (name, avg_rating)
        )
      `)
      .eq("worker_id", workerId)
      .eq("status", "pending")
      .eq("jobs.status","searching")
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(1);

    if (error) {
      console.error("[worker alerts]", error);
      return NextResponse.json({ success: false, error: "Alerts unavailable" }, {status:503});
    }

    if (!alerts || alerts.length === 0) {
      return NextResponse.json({ success: true, data: null });
    }

    const alert = alerts[0];
    const job = alert.jobs as unknown as Record<string, unknown> | null;
    const { data: session } = await supabase.from("dispatch_sessions")
      .select("hirer_lat,hirer_lng,hirer_name,address,estimated_price,price_bump")
      .eq("job_id", alert.job_id).maybeSingle();
    const hirerUser = job?.users as Record<string, unknown> | null;

    const tradeIcons: Record<string, string> = {
      electrician: "⚡", plumber: "🔧", mechanic: "🚗",
      ac_repair: "❄️", carpenter: "🪚", painter: "🎨", mason: "⚒️",
    };
    const trade = String(job?.trade || "technician").toLowerCase();

    // Get worker's current location for distance calc
    const { data: wp } = await supabase
      .from("worker_profiles")
      .select("latitude, longitude")
      .eq("id", workerId)
      .single();

    const coords = [wp?.latitude, wp?.longitude, session?.hirer_lat ?? job?.latitude, session?.hirer_lng ?? job?.longitude];
    if (coords.some(v => v == null || !Number.isFinite(Number(v)))) {
      return NextResponse.json({ success: false, error: "Location unavailable" }, { status: 422 });
    }
    const [wLat, wLng, hLat, hLng] = coords.map(Number);

    // Haversine distance
    const R = 6371;
    const dLat = (hLat - wLat) * Math.PI / 180;
    const dLon = (hLng - wLng) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(wLat * Math.PI / 180) * Math.cos(hLat * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    const distance = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    const eta = Math.round(distance * 6 + 3);

    const basePrice = Number(session?.estimated_price || job?.estimated_price || 400);
    const priceBump = Number(session?.price_bump || 0);
    const earnings=Math.round(Number(alert.payout_amount || basePrice * (1 + priceBump/100)));

    const expiresAt = new Date(alert.expires_at).getTime();
    const secondsLeft = Math.max(0, Math.round((expiresAt - Date.now()) / 1000));

    return NextResponse.json({
      success: true,
      data: {
        id: alert.id,
        jobId: alert.job_id,
        scheduledFor:job?.scheduled_for || null,
        trade,
        tradeIcon: tradeIcons[trade] || "🔧",
        problem: String(job?.problem_type || job?.description || "Service requested").replace(/_/g, " "),
        distance: Math.round(distance * 10) / 10,
        eta,
        earnings,
        hirerRating: Number(hirerUser?.avg_rating || 0),
        hirerName: String(session?.hirer_name || hirerUser?.name || "Customer"),
        duration: "45-60 min",
        isEmergency: job?.urgency === "emergency" || job?.urgency === "sos" || String(job?.problem_type || "").includes("emergency"),
        address: String(session?.address || job?.address || "Customer location"),
        secondsLeft,
        expiresAt:alert.expires_at,
        workerLat: wLat,
        workerLng: wLng,
        hirerLat: hLat,
        hirerLng: hLng,
      },
    });
  } catch (e) {
    console.error("[worker alerts error]", e);
    return NextResponse.json({ success: false, error: "Alerts unavailable" }, {status:503});
  }
}

// Decline only the caller's pending alert. Acceptance and decline cannot both win.
export async function PATCH(req:NextRequest){
  try{
    const user=await getUserFromRequest(req.cookies);
    if(!user)return NextResponse.json({success:false},{status:401});
    if(user.userType!=="worker")return NextResponse.json({success:false},{status:403});
    const {alertId}=await req.json().catch(()=>({}));
    if(typeof alertId!=="string"||!alertId||alertId.length>80)return NextResponse.json({success:false},{status:400});
    const {data,error}=await getSupabase().from("job_alerts").update({status:"declined"}).eq("id",alertId).eq("worker_id",user.sub).eq("status","pending").gt("expires_at",new Date().toISOString()).select("id").maybeSingle();
    if(error)return NextResponse.json({success:false,error:"Could not decline request"},{status:503});
    return NextResponse.json({success:true,declined:!!data});
  }catch{return NextResponse.json({success:false},{status:503});}
}
