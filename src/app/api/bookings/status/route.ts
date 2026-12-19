import { NextRequest, NextResponse } from 'next/server';
import { getSupabase } from '@/lib/supabase';
import { getUserFromRequest } from '@/lib/auth';
import { dbUnavailableIfUnconfigured, dbErrorResponse } from '@/lib/api-errors';

// ═══════════════════════════════════════
// GET /api/bookings/status?id=<bookingId|latest>
// Returns booking status for polling
// ═══════════════════════════════════════

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const jobId = searchParams.get('jobId');
    const jwtPayload = await getUserFromRequest(req.cookies);
    if (!jwtPayload?.sub) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    if (!id && !jobId) {
      return NextResponse.json({ success: false, error: 'id or jobId required' }, { status: 400 });
    }
    const unavailable = dbUnavailableIfUnconfigured('Booking status is temporarily unavailable. Please try again shortly.');
    if (unavailable) return unavailable;
    const supabaseAdmin = getSupabase();

    // Lookup by job_id (used by BookingStore polling)
    if (jobId) {
      const { data } = await supabaseAdmin
        .from('bookings')
        .select('id, status, worker_id, hirer_id, job_id, total_amount, otp, payment_status, created_at')
        .eq('job_id', jobId)
        .neq('status', 'cancelled')
        .order('created_at', { ascending: false })
        .limit(1)
        .single();

      if (data) {
        const isHirer = jwtPayload.sub === data.hirer_id;
        if (!isHirer && jwtPayload.sub !== data.worker_id) {
          return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
        }
        const responseData = { ...data, otp: isHirer ? data.otp : undefined };
        return NextResponse.json({ success: true, data: responseData });
      }

      // No booking yet — 'searching' is only honest if the job exists
      // and belongs to the caller; otherwise 404/403, never a fake status.
      const { data: job } = await supabaseAdmin
        .from('jobs')
        .select('id, hirer_id, status')
        .eq('id', jobId)
        .maybeSingle();
      if (!job) {
        return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
      }
      if (job.hirer_id !== jwtPayload.sub) {
        return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
      }
      return NextResponse.json({ success: true, data: { status: job.status || 'searching', job_id: job.id } });
    }

    // Specific booking by booking ID
    if (id && id !== 'latest') {
      const { data } = await supabaseAdmin
        .from('bookings')
        .select(`
          id, status, worker_id, hirer_id, job_id, total_amount, otp, payment_status, created_at,
          worker_diagnosis, quoted_amount, parts_cost, complexity_level, total_quoted,
          worker_profiles!bookings_worker_id_fkey(upi_id, users!worker_profiles_user_id_fkey(name))
        `)
        .eq('id', id)
        .single();

      if (data) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const raw = data as any;
        const isHirer = jwtPayload.sub === raw.hirer_id;
        if (!isHirer && jwtPayload.sub !== raw.worker_id) {
          return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
        }
        const enriched = {
          ...raw,
          otp: isHirer ? raw.otp : undefined,
          worker_upi_id: raw.worker_profiles?.upi_id || null,
          worker_name: raw.worker_profiles?.users?.name || null
        };
        return NextResponse.json({ success: true, data: enriched });
      }
      return NextResponse.json({ success: false, error: 'Booking not found' }, { status: 404 });
    }

    // Latest booking for the authenticated user
    let query = supabaseAdmin
      .from('bookings')
      .select('id, status, worker_id, hirer_id, job_id, total_amount, otp, payment_status, created_at')
      .order('created_at', { ascending: false })
      .limit(1);

    // Filter by authenticated user if possible
    if (jwtPayload?.sub) {
      query = query.or(`hirer_id.eq.${jwtPayload.sub},worker_id.eq.${jwtPayload.sub}`);
    } else {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const { data } = await query.single();
    if (data) {
      const isHirer = jwtPayload.sub === data.hirer_id;
      const responseData = { ...data, otp: isHirer ? data.otp : undefined };
      return NextResponse.json({ success: true, data: responseData });
    }

    return NextResponse.json({ success: false, error: 'No bookings found' }, { status: 404 });
  } catch (error) {
    console.error('[booking status GET]', error);
    return dbErrorResponse(error, 'Failed to fetch booking status');
  }
}

// POST — Worker updates job status through lifecycle (requires auth)
export async function POST(req: NextRequest) {
  try {
    const supabaseAdmin = getSupabase();
    const jwt = await getUserFromRequest(req.cookies);
    if (!jwt?.sub) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, error: 'JSON body required' }, { status: 400 });
    }
    const { job_id, booking_id, status } = body;

    const validStatuses = ["accepted", "en_route", "arrived", "in_progress", "completed", "cancelled"];
    if (!validStatuses.includes(status)) {
      return NextResponse.json({ success: false, error: "Invalid status" }, { status: 400 });
    }

    const id = booking_id || job_id;
    if (!id) {
      return NextResponse.json({ success: false, error: "Job ID or Booking ID required" }, { status: 400 });
    }

    if (!/^[0-9a-fA-F-]{36}$/.test(String(id))) {
      return NextResponse.json({ success: false, error: "Invalid booking id" }, { status: 400 });
    }
    const unavailable = dbUnavailableIfUnconfigured('Status updates are temporarily unavailable. Please try again shortly.');
    if (unavailable) return unavailable;

    // Caller must be a party; lifecycle statuses are worker-only,
    // cancellation is either party. Fail closed.
    const { data: partyBooking } = await supabaseAdmin
      .from("bookings")
      .select("id, worker_id, hirer_id, jobs(hirer_id)")
      .or(`id.eq.${id},job_id.eq.${id}`)
      .limit(1)
      .maybeSingle();
    if (!partyBooking) {
      return NextResponse.json({ success: false, error: "Booking not found" }, { status: 404 });
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const partyHirerId = partyBooking.hirer_id || (partyBooking as any).jobs?.hirer_id;
    const isPartyWorker = jwt.sub === partyBooking.worker_id;
    const isPartyHirer = jwt.sub === partyHirerId;
    if (!isPartyWorker && !isPartyHirer) {
      return NextResponse.json({ success: false, error: "Forbidden: not your booking" }, { status: 403 });
    }
    if (status !== "cancelled" && !isPartyWorker) {
      return NextResponse.json({ success: false, error: "Forbidden: only the assigned worker can set this status" }, { status: 403 });
    }

    const updateData: Record<string, unknown> = {
      status,
      [`${status}_at`]: new Date().toISOString(),
    };

    if (status === "completed") {
      updateData.completed_at = new Date().toISOString();

      try {
        const { data: booking } = await supabaseAdmin
          .from("bookings")
          .select("worker_id, hirer_price, worker_price, total_amount")
          .eq("id", id)
          .single();

        if (booking?.worker_id) {
          // KaizyScore +10 and total_jobs +1 on every completed job
          const { data: wp } = await supabaseAdmin
            .from("worker_profiles")
            .select("kaizy_score, total_jobs")
            .eq("id", booking.worker_id)
            .single();
          if (wp) {
            await supabaseAdmin.from("worker_profiles").update({
              kaizy_score: Math.min(1000, (wp.kaizy_score || 300) + 10),
              total_jobs: (wp.total_jobs || 0) + 1,
            }).eq("id", booking.worker_id);
          }

          // Commission ledger (table may not exist yet — ignore error)
          const jobAmount = booking.total_amount || booking.worker_price || booking.hirer_price || 0;
          if (jobAmount >= 250) {
            const commission = Math.max(5, Math.round(jobAmount * 0.02));
            supabaseAdmin.from("commission_ledger").insert({
              worker_id: booking.worker_id,
              booking_id: id,
              job_amount: jobAmount,
              commission_amount: commission,
              paid: false,
              created_at: new Date().toISOString(),
            }).then(undefined, () => {/* table may not exist */});
          }
        }
      } catch (e) {
        console.error("[completion handler]", e);
      }
    }

    if (status === "cancelled") {
      // KaizyScore -20 for cancel after accept (only penalise worker cancellations)
      if (jwt?.userType === "worker") {
        try {
          const { data: booking } = await supabaseAdmin
            .from("bookings").select("worker_id, status").eq("id", id).single();
          if (booking?.worker_id && ["accepted", "en_route", "arrived"].includes(booking.status)) {
            const { data: wp } = await supabaseAdmin
              .from("worker_profiles").select("kaizy_score").eq("id", booking.worker_id).single();
            if (wp) {
              await supabaseAdmin.from("worker_profiles").update({
                kaizy_score: Math.max(0, (wp.kaizy_score || 300) - 20),
              }).eq("id", booking.worker_id);
            }
          }
        } catch (e) {
          console.error("[cancel score]", e);
        }
      }
    }

    // Try updating bookings table first
    const { error: bookingError } = await supabaseAdmin
      .from("bookings")
      .update(updateData)
      .eq("id", id);

    // If booking update failed (e.g. job_id was passed), try updating by job_id
    if (bookingError) {
      const { error: jobError } = await supabaseAdmin
        .from("bookings")
        .update(updateData)
        .eq("job_id", id);

      if (jobError) {
        console.error("[status update]", jobError);
      }
    }

    // Also update the job status
    await supabaseAdmin
      .from("jobs")
      .update({ status })
      .eq("id", job_id || id);

    return NextResponse.json({ success: true, status, message: `Status → ${status}` });
  } catch (error) {
    console.error("[booking status POST]", error);
    return dbErrorResponse(error, 'Status update failed. Please try again.');
  }
}
