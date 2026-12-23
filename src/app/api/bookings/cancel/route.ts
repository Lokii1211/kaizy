import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { createNotification } from '@/lib/push-server';
import { rateLimits, getClientIP } from '@/lib/rateLimit';
import { getUserFromRequest } from '@/lib/auth';

// ═══════════════════════════════════════
// BOOKING CANCELLATION — With penalty logic
// Cancellation fees per refund policy:
// < 2 min: Free | After dispatch: ₹25 | After arrival: 50%
// ═══════════════════════════════════════

export async function POST(req: NextRequest) {
  try {
    // Rate limit
    const ip = getClientIP(req.headers);
    const rl = rateLimits.booking(ip);
    if (!rl.allowed) {
      return NextResponse.json({ success: false, error: 'Too many requests' }, { status: 429 });
    }

    const jwt = await getUserFromRequest(req.cookies);
    if (!jwt?.sub) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const body = await req.json();
    const { bookingId, reason } = body;

    if (!bookingId && body.jobId && jwt.userType==="hirer") {
      // Guard the transition on the job row that worker acceptance locks.
      const {data,error}=await supabaseAdmin.from("jobs").update({status:"cancelled"})
        .eq("id",body.jobId).eq("hirer_id",jwt.sub).eq("status","searching").select("id").maybeSingle();
      if(error || !data) return NextResponse.json({success:false,error:"Request changed. Check My bookings."},{status:409});
      await supabaseAdmin.from("job_alerts").update({status:"expired"}).eq("job_id",data.id).in("status",["sent","pending"]);
      return NextResponse.json({success:true});
    }
    if (!bookingId) {
      return NextResponse.json({ success: false, error: 'bookingId required' }, { status: 400 });
    }

    // Fetch current booking
    const { data: booking, error } = await supabaseAdmin
      .from('bookings')
      .select('*, jobs(trade, description, hirer_id)')
      .eq('id', bookingId)
      .single();

    if (error || !booking) {
      return NextResponse.json({ success: false, error: 'Booking not found' }, { status: 404 });
    }

    // cancelledBy is DERIVED from the verified caller vs booking parties
    // — never trusted from the body (fee/score logic depends on it).
    const bookingHirerId = booking.hirer_id || booking.jobs?.hirer_id;
    const cancelledBy: 'hirer' | 'worker' | null =
      jwt.sub === bookingHirerId ? 'hirer' : jwt.sub === booking.worker_id ? 'worker' : null;
    if (!cancelledBy) {
      return NextResponse.json({ success: false, error: 'Forbidden: only a party to this booking can cancel it' }, { status: 403 });
    }

    const now = new Date();
    const createdAt = new Date(booking.created_at);
    const timeSinceBookingMs = now.getTime() - createdAt.getTime();
    const timeSinceBookingMin = timeSinceBookingMs / 60000;
    const status = booking.status;

    // Can't cancel completed/paid bookings
    if (['completed', 'paid', 'cancelled'].includes(status)) {
      return NextResponse.json({
        success: false,
        error: `Cannot cancel a ${status} booking`,
      }, { status: 400 });
    }

    // Calculate cancellation fee
    let cancellationFee = 0;
    let feeReason = '';
    const totalAmount = Number(booking.total_amount) || 0;

    if (cancelledBy === 'hirer') {
      if (timeSinceBookingMin < 2) {
        // Free cancellation within 2 minutes
        cancellationFee = 0;
        feeReason = 'Free cancellation (within 2 minutes)';
      } else if (['pending', 'accepted'].includes(status)) {
        // After acceptance but before dispatch — minimal fee
        cancellationFee = 0;
        feeReason = 'Free cancellation (before dispatch)';
      } else if (status === 'en_route') {
        // After worker dispatched — ₹25 for travel compensation
        cancellationFee = 25;
        feeReason = '₹25 cancellation fee (worker already dispatched)';
      } else if (['arrived', 'in_progress'].includes(status)) {
        // After arrival — 50% fee
        cancellationFee = Math.round(totalAmount * 0.5);
        feeReason = `50% cancellation fee (worker ${status === 'arrived' ? 'has arrived' : 'started work'})`;
      }
    } else if (cancelledBy === 'worker') {
      // Workers can cancel before departing
      if (['pending', 'accepted'].includes(status)) {
        cancellationFee = 0;
        feeReason = 'No fee (cancelled before departure)';
      } else {
        // Worker cancelling after departure — impacts their score
        cancellationFee = 0;
        feeReason = 'No fee but KaizyScore impacted';
      }
    }

    // Update booking status
    const updates = {
      status: 'cancelled',
      cancelled_at: now.toISOString(),
      cancel_reason: reason || 'User cancelled',
    };

    const {data:saved,error:cancelError}=await supabaseAdmin.from('bookings').update(updates)
      .eq('id',bookingId).eq('status',booking.status).select('id').maybeSingle();
    if(cancelError || !saved)return NextResponse.json({success:false,error:"Booking changed. Refresh before cancelling."},{status:409});

    // Update job status too
    if (booking.job_id) {
      await supabaseAdmin.from('jobs').update({ status: 'cancelled' }).eq('id', booking.job_id);
    }

    // Send notifications
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const b = booking as any;
    const hirerId = b?.jobs?.hirer_id || b?.hirer_id;
    const workerId = b?.worker_id;

    if (cancelledBy === 'hirer' && workerId) {
      await createNotification(
        workerId,
        'BOOKING_CANCELLED',
        '❌ Booking cancelled by customer',
        `The hirer cancelled the booking. ${feeReason}`,
        { bookingId }
      );
    }

    if (cancelledBy === 'worker' && hirerId) {
      await createNotification(
        hirerId,
        'BOOKING_CANCELLED',
        '❌ Worker cancelled the booking',
        'We are finding another worker for you.',
        { bookingId }
      );

      // Auto-re-dispatch: Create a new job alert for other workers
      try {
        if (booking.job_id) {
          await supabaseAdmin.from('jobs').update({
            status: 'pending',
            worker_id: null,
          }).eq('id', booking.job_id);
        }
      } catch (e) {
        console.error('[re-dispatch]', e);
      }

      // Worker cancelled AFTER accepting — trigger priority reassignment
      // (₹50 bonus alerts to 5 nearest workers within 15km)
      if (['accepted', 'en_route', 'arrived'].includes(status)) {
        try {
          const origin = req.nextUrl.origin;
          await fetch(`${origin}/api/dispatch/reassign`, {
            method: 'POST',
            // Forward the caller's session: reassign requires verified auth.
            headers: { 'Content-Type': 'application/json', cookie: req.headers.get('cookie') || '' },
            body: JSON.stringify({
              bookingId,
              cancelledWorkerId: workerId,
              reason: reason || 'Worker cancelled after accepting',
            }),
          });
        } catch (e) {
          console.error('[reassign trigger]', e);
        }
      }
    }

    // Impact worker KaizyScore on repeated cancellations
    if (cancelledBy === 'worker' && workerId && !['pending', 'accepted'].includes(status)) {
      try {
        const { data: wp } = await supabaseAdmin
          .from('worker_profiles')
          .select('cancellation_count')
          .eq('id', workerId)
          .single();

        const newCount = (Number(wp?.cancellation_count) || 0) + 1;
        await supabaseAdmin.from('worker_profiles').update({
          cancellation_count: newCount,
        }).eq('id', workerId);
      } catch (e) {
        console.error('[worker cancel count]', e);
      }
    }

    return NextResponse.json({
      success: true,
      data: {
        bookingId,
        status: 'cancelled',
        cancellationFee,
        feeReason,
        cancelledBy: cancelledBy || 'hirer',
        cancelledAt: now.toISOString(),
        refundEligible: cancellationFee < totalAmount,
        refundAmount: Math.max(0, totalAmount - cancellationFee),
      },
    });
  } catch (error) {
    console.error('[booking cancel error]', error);
    return NextResponse.json({ success: false, error: 'Failed to cancel booking' }, { status: 500 });
  }
}
