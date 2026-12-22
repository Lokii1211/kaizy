import { NextRequest, NextResponse } from 'next/server';
import { getSupabase } from '@/lib/supabase';
import { getUserFromRequest } from '@/lib/auth';
import { generateNumericOtp } from '@/lib/otp';
import { createNotification } from '@/lib/push-server';

// ═══════════════════════════════════════
// POST /api/jobs/accept
// Worker accepts a job alert (atomic, race-safe).
// JWT auth required — caller must be the worker they claim.
// Uses PostgreSQL accept_job_atomic function for atomicity.
// ═══════════════════════════════════════

export async function POST(req: NextRequest) {
  try {
    // Auth check — caller must be authenticated as a worker
    const user = await getUserFromRequest(req.cookies);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    if (user.userType !== 'worker') {
      return NextResponse.json({ success: false, error: 'Only workers can accept jobs' }, { status: 403 });
    }

    const { alertId } = await req.json();

    if (!alertId) {
      return NextResponse.json({ success: false, error: 'alertId required' }, { status: 400 });
    }

    // workerId is always the authenticated user — never trust body param
    const workerId = user.sub;

    const supabase = getSupabase();

    const {data:alertRow,error:lookupError}=await supabase.from("job_alerts")
      .select("jobs(scheduled_for)").eq("id",alertId).eq("worker_id",workerId).maybeSingle();
    if (lookupError) return NextResponse.json({success:false,error:"Availability check failed"},{status:503});
    if (!alertRow) return NextResponse.json({success:false,error:"Request unavailable"},{status:404});
    const job=Array.isArray(alertRow.jobs)?alertRow.jobs[0]:alertRow.jobs;
    if(job?.scheduled_for){
      const time=Date.parse(job.scheduled_for);
      if(!(time>Date.now())) return NextResponse.json({success:false,error:"Slot expired"},{status:409});
      const {count,error}=await supabase.from("bookings").select("id",{count:"exact",head:true})
        .eq("worker_id",workerId).neq("status","cancelled")
        .gte("scheduled_for",new Date(time-7200000).toISOString()).lte("scheduled_for",new Date(time+7200000).toISOString());
      if(error || count==null) return NextResponse.json({success:false,error:"Availability check failed"},{status:503});
      if(count) return NextResponse.json({success:false,error:"Slot unavailable"},{status:409});
    }

    // Call the atomic accept function (handles race conditions)
    const { data, error } = await supabase.rpc('accept_job_atomic', {
      p_alert_id: alertId,
      p_worker_id: workerId,
    });

    if (error) {
      console.error('[accept error]', error);
      return NextResponse.json({
        success: false,
        error: 'Job already taken or expired',
        reason: 'already_taken',
      }, { status: 409 });
    }

    if (!data?.success) {
      return NextResponse.json({
        success: false,
        error: data?.reason || 'Could not accept job',
        reason: data?.reason,
      }, { status: 409 });
    }

    const jobId=data.job_id as string;
    const bookingId=data.booking_id as string;
    if (!bookingId || bookingId===jobId) return NextResponse.json({success:false,error:"Booking not confirmed"},{status:503});

    // Get booking and hirer details for notification
    const { data: booking } = await supabase
      .from('bookings')
      .select('hirer_id')
      .eq('id', bookingId)
      .single();

    // Get worker name
    const { data: worker } = await supabase
      .from('users')
      .select('name')
      .eq('id', workerId)
      .single();

    // Notify hirer that worker accepted
    if (booking?.hirer_id) {
      await createNotification(
        booking.hirer_id,
        'BOOKING_ACCEPTED',
        `✅ ${worker?.name || 'Worker'} accepted your job!`,
        "Open My bookings for details.",
        {bookingId,workerId,workerName:worker?.name}
      ).catch(()=>console.warn("Booking notification unavailable"));
    }

    return NextResponse.json({
      success: true,
      data: {
        bookingId,
        jobId,
        message: 'Job accepted! Navigate to the customer.',
      },
    });
  } catch (error) {
    console.error('[jobs/accept error]', error);
    return NextResponse.json({ success: false, error: 'Failed to accept job' }, { status: 500 });
  }
}
