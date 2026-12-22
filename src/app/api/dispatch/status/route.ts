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
    const workerStatuses = ["en_route", "arrived", "working", "in_progress", "completed"];
    const hirerStatuses = ["confirmed", "cancelled"];
    if (!workerStatuses.includes(status) && !hirerStatuses.includes(status)) {
      return NextResponse.json({ success: false, error: "Invalid status" }, { status: 400 });
    }
    const unavailable = dbUnavailableIfUnconfigured("Status updates are temporarily unavailable. Please try again shortly.");
    if (unavailable) return unavailable;

    const supabase = getSupabase();

    // Fetch booking with hirer and worker info
    const { data: booking, error: fetchErr } = await supabase
      .from("bookings")
      .select("*, jobs(hirer_id, address), worker:worker_id(name), hirer:hirer_id(name)")
      .eq("id", bookingId)
      .single();

    if (fetchErr || !booking) {
      return NextResponse.json({ success: false, error: "Booking not found" }, { status: 404 });
    }

    const callerId = jwt.sub;
    const isWorker = callerId === booking.worker_id;
    const isHirer = callerId === booking.hirer_id || callerId === booking.jobs?.hirer_id;

    // Validate role transitions — fail closed. ('confirmed' releases
    // payment, so hirer-only enforcement here is a money guard.)
    if (workerStatuses.includes(status) && !isWorker) {
      return NextResponse.json({ success: false, error: "Forbidden: only the assigned worker can set this status" }, { status: 403 });
    }
    if (hirerStatuses.includes(status) && !isHirer) {
      return NextResponse.json({ success: false, error: "Forbidden: only the booking customer can set this status" }, { status: 403 });
    }
    if (status === "confirmed" && booking.status !== "completed") {
      return NextResponse.json({ success: false, error: "Only completed jobs can be confirmed." }, { status: 409 });
    }
    let notify: (() => Promise<unknown>) | undefined;
    const updatePayload: Record<string, unknown> = {
      status,
      updated_at: new Date().toISOString(),
    };

    const nowIso = new Date().toISOString();
    const hirerUserId = booking.hirer_id || booking.jobs?.hirer_id;
    const workerUserId = booking.worker_id;
    const workerName = booking.worker?.name || "Kaizy Captain";

    // Status-specific timestamp and notification side effects
    if (status === "en_route") {
      updatePayload.departed_at = nowIso;
      if (hirerUserId) {
        notify = () => sendPushNotification(
          hirerUserId,
          `🚗 ${workerName} is on the way!`,
          `${workerName} has departed and is navigating to your address.`,
          `/hirer/tracking/${bookingId}`
        ).catch(() => {});
      }
    } else if (status === "arrived") {
      updatePayload.arrived_at = nowIso;
      if (hirerUserId) {
        notify = () => sendPushNotification(
          hirerUserId,
          `📍 ${workerName} has arrived!`,
          `${workerName} is at your location. Please share your 4-digit start OTP shown in the app.`,
          `/hirer/tracking/${bookingId}`
        ).catch(() => {});
      }
    } else if (status === "working" || status === "in_progress") {
      updatePayload.started_at = nowIso;
    } else if (status === "completed") {
      updatePayload.completed_at = nowIso;
      updatePayload.auto_release_at = new Date(Date.now() + 48 * 3600000).toISOString(); // 48h escrow window

      if (hirerUserId) {
        notify = () => sendPushNotification(
          hirerUserId,
          `✅ Job Completed by ${workerName}!`,
          `Please inspect the completed work, confirm the invoice, and rate your captain.`,
          `/booking/review?bookingId=${bookingId}`
        ).catch(() => {});
      }
    } else if (status === "confirmed") {
      updatePayload.confirmed_at = nowIso;
      // Completion alone does not establish payment or payout.

      if (workerUserId) {
        notify = () => sendPushNotification(
          workerUserId,
          `Job completion confirmed`,
          `The hirer confirmed completion. Check earnings for payment status.`,
          `/earnings`
        ).catch(() => {});
      }
    } else if (status === "cancelled") {
      updatePayload.cancelled_at = nowIso;
    }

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
    if (notify) await notify();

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
