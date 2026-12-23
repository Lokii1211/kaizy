import { NextRequest, NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getUserFromRequest } from "@/lib/auth";
import { sendPushNotification } from "@/lib/push-server";
import { dbUnavailableIfUnconfigured, dbErrorResponse, serviceUnavailable } from "@/lib/api-errors";

// ═══════════════════════════════════════════════════════
// PUT /api/dispatch/status
// Booking Status State Machine with Role Guards and Timestamps
// ═══════════════════════════════════════════════════════

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { bookingId, status } = body;

    if (!bookingId || !status) {
      return NextResponse.json(
        { success: false, error: "bookingId and status are required" },
        { status: 400 }
      );
    }

    const jwt = await getUserFromRequest(req.cookies);
    if (!jwt?.sub) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }
    if(status!=="confirmed")return NextResponse.json({success:false,error:"Use the booking status flow."},{status:410});
    const unavailable = dbUnavailableIfUnconfigured("Status updates are temporarily unavailable. Please try again shortly.");
    if (unavailable) return unavailable;

    const supabase = getSupabase();

    // Fetch booking with hirer and worker info
    const { data: booking, error: fetchErr } = await supabase
      .from("bookings")
      .select("id, status, worker_id, hirer_id")
      .eq("id", bookingId)
      .single();

    if (fetchErr || !booking) {
      return NextResponse.json({ success: false, error: "Booking not found" }, { status: 404 });
    }

    const callerId = jwt.sub;
    if(booking.hirer_id!==callerId)return NextResponse.json({success:false,error:"Only the booking customer can confirm."},{status:403});
    if(booking.status!=="completed")return NextResponse.json({success:false,error:"Only completed jobs can be confirmed."},{status:409});
    const nowIso=new Date().toISOString();
    const updatePayload={status,updated_at:nowIso,confirmed_at:nowIso};
    const notify=()=>sendPushNotification(booking.worker_id,"Job completion confirmed","Check earnings for payment status.","/earnings").catch(()=>{});

    const { data: saved, error: updateErr } = await supabase
      .from("bookings")
      .update(updatePayload)
      .eq("id", bookingId)
      .eq("status", booking.status)
      .select("id").maybeSingle();

    if (updateErr) {
      console.error("[dispatch/status update error]", updateErr);
      return serviceUnavailable("Failed to update status. Please try again.");
    }

    if (!saved) return NextResponse.json({ success: false, error: "Booking changed. Refresh and retry." }, { status: 409 });
    if (booking.worker_id) await notify();

    return NextResponse.json({
      success: true,
      bookingId,
      status,
      updated_at: nowIso,
    });
  } catch (error) {
    console.error("[dispatch/status error]", error);
    return dbErrorResponse(error, "Status update failed. Please try again.");
  }
}
