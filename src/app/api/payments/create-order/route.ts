import { NextRequest, NextResponse } from 'next/server';
import { getSupabase } from '@/lib/supabase';
import { getUserFromRequest } from '@/lib/auth';
import { dbUnavailableIfUnconfigured, dbErrorResponse, serviceUnavailable } from '@/lib/api-errors';

// ═══════════════════════════════════════
// POST /api/payments/create-order — Create Razorpay order
// ═══════════════════════════════════════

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
    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
      return serviceUnavailable('Payments are temporarily unavailable. Please try again shortly.');
    }
    const unavailable = dbUnavailableIfUnconfigured('Payments are temporarily unavailable. Please try again shortly.');
    if (unavailable) return unavailable;
    const supabaseAdmin = getSupabase();

    const { data: booking } = await supabaseAdmin
      .from('bookings')
      .select('*, jobs(hirer_id)')
      .eq('id', bookingId)
      .single();

    if (!booking) {
      return NextResponse.json({ success: false, error: 'Booking not found' }, { status: 404 });
    }

    const hirerId = booking.hirer_id || booking.jobs?.hirer_id;
    if (!hirerId || hirerId !== jwt.sub) {
      return NextResponse.json({ success: false, error: 'Forbidden: only the booking customer can pay' }, { status: 403 });
    }
    if (booking.payment_status === 'captured') {
      return NextResponse.json({ success: false, error: 'Booking already paid' }, { status: 409 });
    }

    const amountPaise = Math.round(Number(booking.total_amount) * 100);
    if (!(amountPaise > 0)) {
      return NextResponse.json({ success: false, error: 'Booking amount not set' }, { status: 400 });
    }

    // Create Razorpay order
    const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64');

    const rzpResponse = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: { 'Authorization': `Basic ${auth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: amountPaise,
        currency: 'INR',
        receipt: `kaizy_${bookingId.substring(0, 8)}`,
        notes: { bookingId, hirerId: booking.hirer_id, workerId: booking.worker_id },
      }),
    });

    const order = await rzpResponse.json();

    if (order.error) {
      console.error('[razorpay error]', order.error);
      return serviceUnavailable('Payment setup failed. Please try again shortly.');
    }

    // Update booking with order ID
    await supabaseAdmin
      .from('bookings')
      .update({ razorpay_order_id: order.id, payment_status: 'order_created' })
      .eq('id', bookingId);

    return NextResponse.json({
      success: true,
      data: {
        orderId: order.id,
        amount: amountPaise,
        currency: 'INR',
        keyId: process.env.RAZORPAY_KEY_ID,
      },
    });
  } catch (error) {
    console.error('[payments/create-order error]', error);
    return dbErrorResponse(error, 'Payment creation failed. Please try again.', 503);
  }
}
