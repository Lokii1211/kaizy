import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { createNotification } from '@/lib/push-server';
import { hasCapturedPayment, verifyPaymentSignature, getRazorpayMode, isDummyOrderId } from '@/lib/razorpay';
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

    const mode = getRazorpayMode();
    if (mode === 'unconfigured') {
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
    if(dummy!==(mode==='dummy'))return NextResponse.json({success:false,error:'Payment mode mismatch'},{status:409});

    // Bind payment to THIS booking's order + payer; block replay of a
    // valid signature against another booking, and double-crediting.
    const { data: existing, error: readError } = await supabaseAdmin
      .from('bookings')
      .select('*, jobs(hirer_id)')
      .eq('id', bookingId)
      .single();
    if (readError && readError.code !== 'PGRST116') return serviceUnavailable();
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
    if(existing.checkout_mode && existing.checkout_mode!==mode)return NextResponse.json({success:false,error:'Payment mode changed'},{status:409});
    if (existing.payment_status === 'captured') {
      if (existing.razorpay_payment_id === paymentId) {
        return NextResponse.json({ success: true, message: 'Payment already verified',mode,testMode:mode!=='live' });
      }
      return NextResponse.json({ success: false, error: 'Booking already paid' }, { status: 409 });
    }

    if(existing.checkout_mode && existing.checkout_mode!==mode)return NextResponse.json({success:false,error:"Payment mode changed"},{status:409});
    if(existing.status!=="completed")return NextResponse.json({success:false,error:"Job must be complete"},{status:409});
    if (!dummy) {
      try {
        if (!await hasCapturedPayment(paymentId, orderId, Number(existing.total_amount))) {
          return NextResponse.json({ success: false, error: 'Capture not confirmed. Check your payment before paying again.' }, { status: 409 });
        }
      } catch {
        return serviceUnavailable('Unable to confirm capture. Check your payment before paying again.');
      }
    }

    // Update booking
    const { data: booking, error: saveError } = await supabaseAdmin
      .from('bookings')
      .update({
        razorpay_payment_id: paymentId,
        payment_status: 'captured',
      })
      .eq('id', bookingId)
      .eq('total_amount', existing.total_amount).eq("status",existing.status)
      .eq('razorpay_order_id', orderId)
      .eq('payment_status', 'order_created')
      .select()
      .maybeSingle();

    if (saveError) return serviceUnavailable('Could not confirm payment. Check payment status before retrying.');
    if (!booking) return NextResponse.json({ success: false, error: 'Payment status changed. Refresh booking.' }, { status: 409 });

    // Test and dummy checkouts never create real earnings or payment notifications.
    if (mode === 'live' && !dummy) {
      const gross=Number(booking.total_amount);
      const net=booking.net_to_worker==null?gross-Math.max(0,Number(booking.platform_fee||0)):Number(booking.net_to_worker);
      if(!Number.isFinite(net)||net<0||net>gross)return NextResponse.json({success:true,earningsPending:true,mode,testMode:false,message:'Payment recorded. Earnings reconciliation pending. Do not pay again.'});
      const { error: ledgerError } = await supabaseAdmin.from('earnings').insert({
        worker_id: booking.worker_id,
        booking_id: bookingId,
        amount: net,
        type: 'job_payment',
        status: 'pending',
      });
      if (ledgerError) {
        console.error('[payments/verify] earnings reconciliation required', bookingId);
        return NextResponse.json({ success: true, earningsPending: true, mode, testMode: false,
          message: 'Payment recorded. Earnings reconciliation pending. Do not pay again.' });
      }
      if (booking.worker_id) {
        await createNotification(
          booking.worker_id, 'PAYMENT_RECEIVED',
          'Booking payment recorded',
          'Check your earnings for the pending amount.',
          { bookingId, amount: net }
        ).catch(() => console.error('[payments/verify] notification failed', bookingId));
      }
    }

    return NextResponse.json({
      success: true,
      message: mode !== 'live'
        ? 'Test payment verified — no real money was charged'
        : 'Payment verified successfully',
      mode,
      testMode: mode !== 'live',
    });
  } catch (error) {
    console.error('[payments/verify error]', error);
    return dbErrorResponse(error, 'Payment verification failed. Please try again.', 503);
  }
}
