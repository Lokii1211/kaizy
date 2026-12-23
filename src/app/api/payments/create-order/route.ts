import { NextRequest, NextResponse } from 'next/server';
import { getSupabase } from '@/lib/supabase';
import { getUserFromRequest } from '@/lib/auth';
import { createEscrowOrder, getRazorpayMode } from '@/lib/razorpay';
import { dbUnavailableIfUnconfigured, dbErrorResponse, serviceUnavailable } from '@/lib/api-errors';

// POST /api/payments/create-order — Create Razorpay order.
// Modes: dummy (simulated, no real money) / test (rzp_test_ keys) /
// live (rzp_live_ keys). Response always carries mode + testMode so
// the UI can label test checkouts clearly.

export async function POST(req: NextRequest) {
  try {
    const jwt = await getUserFromRequest(req.cookies);
    if (!jwt?.sub) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    const body = await req.json().catch(() => null);
    const bookingId = body?.bookingId;
    if (!bookingId) {
      return NextResponse.json({ success: false, error: 'bookingId required' }, { status: 400 });
    }
    const mode = getRazorpayMode();
    if (mode === 'unconfigured') {
      return serviceUnavailable('Payments are temporarily unavailable. Please try again shortly.');
    }
    const unavailable = dbUnavailableIfUnconfigured('Payments are temporarily unavailable. Please try again shortly.');
    if (unavailable) return unavailable;
    const supabaseAdmin = getSupabase();

    const { data: booking, error: readError } = await supabaseAdmin
      .from('bookings')
      .select('*, jobs(hirer_id)')
      .eq('id', bookingId)
      .single();

    if (readError && readError.code !== 'PGRST116') return serviceUnavailable();
    if (!booking) {
      return NextResponse.json({ success: false, error: 'Booking not found' }, { status: 404 });
    }

    const hirerId = booking.hirer_id || booking.jobs?.hirer_id;
    if (!hirerId || hirerId !== jwt.sub) {
      return NextResponse.json({ success: false, error: 'Forbidden: only the booking customer can pay' }, { status: 403 });
    }
    if(!["completed","confirmed"].includes(booking.status) || !["pending","failed","order_created"].includes(booking.payment_status || "pending")){
      return NextResponse.json({success:false,error:"Only unpaid completed jobs are eligible"},{status:409});
    }
    if (booking.payment_status === 'captured') {
      return NextResponse.json({ success: false, error: 'Booking already paid' }, { status: 409 });
    }

    const amountInr = Number(booking.total_amount);
    if (!Number.isFinite(amountInr) || amountInr <= 0) {
      return NextResponse.json({ success: false, error: 'Booking amount not set' }, { status: 400 });
    }


    if(booking.checkout_mode && booking.checkout_mode!==mode)return NextResponse.json({success:false,error:"Payment channel changed"},{status:409});
    if(booking.payment_status==="order_created" && booking.razorpay_order_id && booking.checkout_mode===mode && mode!=="dummy"){
      return NextResponse.json({success:true,data:{orderId:booking.razorpay_order_id,amount:Math.round(amountInr*100),
        keyId:process.env.RAZORPAY_KEY_ID,currency:"INR",mode,testMode:mode!=="live"}});
    }
    let order;
    try {
      order = await createEscrowOrder({
        bookingId,
        amount: amountInr,
        workerName: '',
        hirerName: '',
        description: `Kaizy booking ${String(bookingId).substring(0, 8)}`,
      });
    } catch (err) {
      console.error('[payments/create-order razorpay error]', err);
      return serviceUnavailable('Payment setup failed. Please try again shortly.');
    }

    const update = supabaseAdmin
      .from('bookings')
      .update({ checkout_mode:mode, razorpay_order_id: order.orderId, payment_status: 'order_created' })
      .eq('id', bookingId)
      .eq('total_amount', booking.total_amount).eq("status",booking.status);
    // Only attach the order if checkout has not changed during the provider call.
    if(booking.checkout_mode==null)update.is("checkout_mode",null);
    else update.eq("checkout_mode",mode);
    const guarded = booking.razorpay_order_id == null
      ? update.is('razorpay_order_id', null)
      : update.eq('razorpay_order_id', booking.razorpay_order_id);
    const { data: saved, error: saveError } = await (booking.payment_status == null
      ? guarded.is('payment_status', null)
      : guarded.eq('payment_status', booking.payment_status))
      .select('id').maybeSingle();
    if (saveError) return serviceUnavailable('Could not save checkout. Please retry.');
    if (!saved) return NextResponse.json({ success: false, error: 'Booking changed. Refresh before paying.' }, { status: 409 });

    return NextResponse.json({
      success: true,
      data: {
        orderId: order.orderId,
        amount: order.amountPaise,
        currency: order.currency,
        keyId: order.razorpayKeyId,
        mode: order.mode,
        testMode: order.testMode,
        ...(order.dummyPayment ? { dummyPayment: order.dummyPayment } : {}),
      },
    });
  } catch (error) {
    console.error('[payments/create-order error]', error);
    return dbErrorResponse(error, 'Payment creation failed. Please try again.', 503);
  }
}
