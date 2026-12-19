import { NextRequest, NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { createEscrowOrder } from "@/lib/razorpay";
import { sendPushNotification } from "@/lib/push-server";
import { getUserFromRequest } from "@/lib/auth";

// ═══════════════════════════════════════════════════════
// POST /api/dispatch/approve-quote
// Hirer Authorizes Quote -> Generates Razorpay Order for Remaining Balance
// ═══════════════════════════════════════════════════════

export async function POST(req: NextRequest) {
  try {
    const jwt = await getUserFromRequest(req.cookies);
    if (!jwt?.sub) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const { bookingId } = body;

    if (!bookingId) {
      return NextResponse.json({ success: false, error: "bookingId is required" }, { status: 400 });
    }

    const supabase = getSupabase();

    // 1. Fetch booking total_amount and visit_charge
    const { data: booking, error: fetchErr } = await supabase
      .from("bookings")
      .select("*, worker:worker_id(name), jobs(trade, hirer_id)")
      .eq("id", bookingId)
      .single();

    if (fetchErr || !booking) {
      return NextResponse.json({ success: false, error: "Booking not found" }, { status: 404 });
    }

    const approveHirerId = booking.hirer_id || booking.jobs?.hirer_id;
    if (!approveHirerId || approveHirerId !== jwt.sub) {
      return NextResponse.json({ success: false, error: "Forbidden: only the booking customer can approve the quote" }, { status: 403 });
    }

    const totalAmount = Number(booking.total_amount) || Number(booking.total_quoted) || 350;
    const visitCharge = Number(booking.visit_charge) || 49;
    const remaining = Math.max(0, totalAmount - visitCharge);

    // 2. Create Razorpay order for remaining balance.
    // Fail closed: never approve against a mock/fallback order id.
    let orderId: string;
    try {
      const order = await createEscrowOrder({
        bookingId: booking.id,
        amount: remaining,
        workerName: booking.worker?.name || "Kaizy Captain",
        hirerName: "Customer",
        description: `Remaining balance for ${booking.jobs?.trade || "service"}`,
      });
      if (!order?.orderId || order.orderId.startsWith("order_mock_")) {
        throw new Error("payment order unavailable");
      }
      orderId = order.orderId;
    } catch {
      return NextResponse.json({ success: false, error: "Payment setup failed. Quote not approved." }, { status: 502 });
    }

    const nowIso = new Date().toISOString();

    // 3. Update bookings record
    await supabase
      .from("bookings")
      .update({
        status: "quote_approved",
        quote_approved_at: nowIso,
        updated_at: nowIso,
      })
      .eq("id", bookingId);

    // 4. Notify Worker that quote has been approved & work can begin
    if (booking.worker_id) {
      sendPushNotification(
        booking.worker_id,
        `✅ Quote Approved by Customer!`,
        `The customer approved your ₹${totalAmount} quote. You can now begin work.`,
        `/active-job`
      ).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      orderId,
      amount: remaining,
      totalAmount,
      visitCharge,
    });
  } catch (error) {
    console.error("[dispatch/approve-quote error]", error);
    return NextResponse.json({ success: false, error: "Approval failed" }, { status: 500 });
  }
}
