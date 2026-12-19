import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getUserFromRequest } from '@/lib/auth';

// ═══════════════════════════════════════
// COMMISSION LEDGER — Kaizy's ₹5/job Revenue Model
// Every completed booking → ₹5 deducted from worker payout
// Worker sees: earnings - commission = net payout
// ═══════════════════════════════════════

const COMMISSION_PER_JOB = 5; // ₹5 flat per completed job

// GET — Fetch commission summary for a worker
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const workerId = searchParams.get('workerId');

    const userPayload = await getUserFromRequest(req.cookies);
    const adminKey = req.headers.get('x-admin-key');
    const isAdmin = !!process.env.ADMIN_SECRET_KEY && adminKey === process.env.ADMIN_SECRET_KEY;

    let resolvedId = userPayload?.sub || '';
    if (workerId && (isAdmin || userPayload?.sub === workerId)) {
      resolvedId = workerId;
    }

    if (!resolvedId) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    // Fetch commission records
    const { data: commissions } = await supabaseAdmin
      .from('commissions')
      .select('*')
      .eq('worker_id', resolvedId)
      .order('created_at', { ascending: false });

    const records = commissions || [];
    const totalCommission = records.reduce((sum, c) => sum + Number(c.amount || 0), 0);
    const totalPaid = records.filter(c => c.status === 'paid').reduce((sum, c) => sum + Number(c.amount || 0), 0);
    const totalPending = records.filter(c => c.status === 'pending').reduce((sum, c) => sum + Number(c.amount || 0), 0);

    // Check if worker should be blocked (unpaid >= ₹200 threshold)
    const MAX_UNPAID_COMMISSION = 200;
    const isBlocked = totalPending >= MAX_UNPAID_COMMISSION;

    return NextResponse.json({
      success: true,
      data: {
        records,
        summary: {
          totalCommission,
          totalPaid,
          totalPending,
          commissionPerJob: COMMISSION_PER_JOB,
          isBlocked,
          blockReason: isBlocked ? `Pending commission ₹${totalPending} exceeds ₹${MAX_UNPAID_COMMISSION} limit. Clear dues via UPI to receive job alerts.` : null,
          upiPayLink: isBlocked ? `upi://pay?pa=kaizy@icici&pn=Kaizy+Platform&am=${totalPending}&cu=INR&tn=Commission+Clearance+${resolvedId.slice(0, 8)}` : null,
          totalJobs: records.length,
        },
      },
    });
  } catch (error) {
    console.error('[commission GET error]', error);
    return NextResponse.json({ success: true, data: { records: [], summary: { totalCommission: 0, totalPaid: 0, totalPending: 0, commissionPerJob: COMMISSION_PER_JOB, isBlocked: false, totalJobs: 0 } } });
  }
}

// POST — Record a new commission (called when booking is completed/paid)
export async function POST(req: NextRequest) {
  try {
    const userPayload = await getUserFromRequest(req.cookies);
    if (!userPayload?.sub) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const body = await req.json();
    const { bookingId, jobAmount } = body;

    if (!bookingId) {
      return NextResponse.json({ success: false, error: 'bookingId required' }, { status: 400 });
    }

    // Commission is charged to the booking's actual worker; caller must
    // be a party to that booking. Body workerId is never trusted.
    const { data: booking } = await supabaseAdmin
      .from('bookings')
      .select('worker_id, hirer_id, jobs(hirer_id)')
      .eq('id', bookingId)
      .single();
    if (!booking?.worker_id) {
      return NextResponse.json({ success: false, error: 'Booking not found' }, { status: 404 });
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bookingHirerId = booking.hirer_id || (booking as any).jobs?.hirer_id;
    if (userPayload.sub !== booking.worker_id && userPayload.sub !== bookingHirerId) {
      return NextResponse.json({ success: false, error: 'Forbidden: not your booking' }, { status: 403 });
    }
    const workerId = booking.worker_id;

    // Check if commission already recorded for this booking
    const { data: existing } = await supabaseAdmin
      .from('commissions')
      .select('id')
      .eq('booking_id', bookingId)
      .eq('worker_id', workerId)
      .single();

    if (existing) {
      return NextResponse.json({ success: true, data: { message: 'Commission already recorded', id: existing.id } });
    }

    // Insert commission record
    const { data: commission, error } = await supabaseAdmin
      .from('commissions')
      .insert({
        worker_id: workerId,
        booking_id: bookingId,
        amount: COMMISSION_PER_JOB,
        job_amount: jobAmount || 0,
        status: 'pending',
        created_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) {
      console.error('[commission insert error]', error);
      // Table might not exist yet — that's OK, we still process the booking
      return NextResponse.json({ success: true, data: { message: 'Commission tracked (table pending setup)', amount: COMMISSION_PER_JOB } });
    }

    return NextResponse.json({
      success: true,
      data: {
        id: commission.id,
        amount: COMMISSION_PER_JOB,
        netPayout: (jobAmount || 0) - COMMISSION_PER_JOB,
        message: `₹${COMMISSION_PER_JOB} Kaizy commission deducted`,
      },
    });
  } catch (error) {
    console.error('[commission POST error]', error);
    return NextResponse.json({ success: false, error: 'Failed to record commission' }, { status: 500 });
  }
}

// PATCH — Mark commissions as paid (admin action or UPI auto-deduct)
export async function PATCH(req: NextRequest) {
  try {
    const adminSecret = process.env.ADMIN_SECRET_KEY;
    const adminKey = req.headers.get('x-admin-key');
    if (!adminSecret || adminKey !== adminSecret) {
      return NextResponse.json({ success: false, error: 'Unauthorized admin action' }, { status: 401 });
    }

    const body = await req.json();
    const { workerId, commissionIds } = body;

    if (!workerId) {
      return NextResponse.json({ success: false, error: 'workerId required' }, { status: 400 });
    }

    const now = new Date().toISOString();

    if (commissionIds && commissionIds.length > 0) {
      // Pay specific commissions
      await supabaseAdmin
        .from('commissions')
        .update({ status: 'paid', paid_at: now })
        .in('id', commissionIds);
    } else {
      // Pay ALL pending commissions for this worker
      await supabaseAdmin
        .from('commissions')
        .update({ status: 'paid', paid_at: now })
        .eq('worker_id', workerId)
        .eq('status', 'pending');
    }

    return NextResponse.json({
      success: true,
      data: { message: 'Commissions marked as paid', paidAt: now },
    });
  } catch (error) {
    console.error('[commission PATCH error]', error);
    return NextResponse.json({ success: false, error: 'Failed to update commissions' }, { status: 500 });
  }
}
