import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { createNotification } from '@/lib/push-server';
import { verifyPaymentSignature, getRazorpayMode, isDummyOrderId } from '@/lib/razorpay';
import { getUserFromRequest } from '@/lib/auth';
import { dbUnavailableIfUnconfigured, dbErrorResponse, serviceUnavailable } from '@/lib/api-errors';

// ═══════════════════════════════════════
// POST /api/payments/verify — Verify Razorpay payment
// ═══════════════════════════════════════

export async function POST(req: NextRequest) {
  try {
    const jwt = await getUserFromRequest(req.cookies);
    if (!jwt?.sub) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const { bookingId, orderId, paymentId, signature } = body || {};
    if (!bookingId || !orderId || !paymentId || !signature) {
      return NextResponse.json({ success: false, error: 'bookingId, orderId, paymentId and signature required' }, { status: 400 });
    }

    if (getRazorpayMode() === 'unconfigured') {
      return serviceUnavailable('Payments are temporarily unavailable. Please try again shortly.');
    }

    const unavailable = dbUnavailableIfUnconfigured('Payments are temporarily unavailable. Please try again shortly.');
    if (unavailable) return unavailable;

    // Verify signature (real Razorpay HMAC, or dummy HMAC for dummy
    // orders while dummy mode is enabled — see lib/razorpay).
    const valid = verifyPaymentSignature({
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: signature,
    });
    if (!valid) {
      return NextResponse.json({ success: false, error: 'Payment verification failed' }, { status: 400 });
    }
    const dummy = isDummyOrderId(orderId);

    // Bind payment to THIS booking's order + payer; block replay of a
    // valid signature against another booking, and double-crediting.
    const { data: existing } = await supabaseAdmin
      .from('bookings')
      .select('*, jobs(hirer_id)')
      .eq('id', bookingId)
      .single();
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Booking not found' }, { status: 404 });
    }
    const payerId = existing.hirer_id || existing.jobs?.hirer_id;
    if (!payerId || payerId !== jwt.sub) {
      return NextResponse.json({ success: false, error: 'Forbidden: only the booking customer can verify payment' }, { status: 403 });
    }
    if (!existing.razorpay_order_id || existing.razorpay_order_id !== orderId) {
      return NextResponse.json({ success: false, error: 'Order does not match this booking' }, { status: 400 });
    }
    if (existing.payment_status === 'captured') {
      if (existing.razorpay_payment_id === paymentId) {
        return NextResponse.json({ success: true, message: 'Payment already verified' });
      }
      return NextResponse.json({ success: false, error: 'Booking already paid' }, { status: 409 });
    }

    // Update booking
    const { data: booking } = await supabaseAdmin
      .from('bookings')
      .update({
        razorpay_payment_id: paymentId,
        payment_status: 'captured',
      })
      .eq('id', bookingId)
      .select()
      .single();

    // Notify worker about payment (never for dummy/test payments —
    // no real money moved, so no "payment secured" message)
    if (!dummy && booking?.worker_id) {
      await createNotification(
        booking.worker_id,
        'PAYMENT_RECEIVED',
        `💰 ₹${booking.net_to_worker} payment secured!`,
        `Payment will be released after job completion.`,
        { bookingId, amount: booking.net_to_worker }
      );
    }

    // Add to earnings ledger (skipped for dummy payments)
    if (!dummy && booking) {
      await supabaseAdmin.from('earnings').insert({
        worker_id: booking.worker_id,
        booking_id: bookingId,
        amount: booking.net_to_worker,
        type: 'job_payment',
        status: 'pending',
      });
    }

    return NextResponse.json({
      success: true,
      message: dummy
        ? 'Dummy test payment verified — no real money was charged'
        : 'Payment verified successfully',
      mode: getRazorpayMode(),
      testMode: dummy || getRazorpayMode() === 'test',
    });
  } catch (error) {
    console.error('[payments/verify error]', error);
    return dbErrorResponse(error, 'Payment verification failed. Please try again.', 503);
  }
}
