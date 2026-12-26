import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getUserFromRequest } from '@/lib/auth';
import {summarizeCommissions} from '@/lib/commission-summary';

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

    if(!isAdmin && userPayload?.userType!=="worker")return NextResponse.json({success:false,error:"Workers only"},{status:403});
    // Fetch commission records
    const { data: commissions,error:ledgerError } = await supabaseAdmin
      .from('commissions')
      .select('*')
      .eq('worker_id', resolvedId)
      .order('created_at', { ascending: false });

    if(ledgerError)return NextResponse.json({success:false,error:"Commission ledger unavailable"},{status:503});
    const records=commissions||[];
    const summary=summarizeCommissions(records);
    return NextResponse.json({
      success: true,
      data: {
        records,
        summary: {...summary,commissionPerJob:COMMISSION_PER_JOB,
          blockReason:summary.isBlocked?"Pending commission limit reached. Contact support for verified settlement.":null,
          upiPayLink:null,
        },
      },
    });
  } catch (error) {
    console.error('[commission GET error]', error);
    return NextResponse.json({success:false,error:"Commission ledger unavailable"},{status:503});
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
    const { bookingId } = body;

    if (!bookingId) {
      return NextResponse.json({ success: false, error: 'bookingId required' }, { status: 400 });
    }

    // Commission is charged to the booking's actual worker; caller must
    // be a party to that booking. Body workerId is never trusted.
    const { data: booking } = await supabaseAdmin
      .from('bookings')
      .select('worker_id, hirer_id, status,payment_status,checkout_mode,total_amount,platform_fee,jobs(hirer_id)')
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
    if(booking.status!=="completed"||booking.checkout_mode!=="cash"||booking.payment_status!=="captured"||!(Number(booking.total_amount)>0))return NextResponse.json({success:false,error:"Verified cash receipt required"},{status:409});
    const workerId = booking.worker_id;
    const jobAmount=Number(booking.total_amount);
    const fee=booking.platform_fee==null?NaN:Number(booking.platform_fee);
    if(!Number.isFinite(fee)||fee<0||fee>jobAmount)return NextResponse.json({success:false,error:"Booking fee unavailable"},{status:409});
    if(fee===0)return NextResponse.json({success:true,data:{amount:0,message:"No commission due"}});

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
      .upsert({
        worker_id: workerId,
        booking_id: bookingId,
        amount: fee,
        job_amount: jobAmount,
        status: 'pending',
        created_at: new Date().toISOString(),
      },{onConflict:'worker_id,booking_id',ignoreDuplicates:true})
      .select()
      .maybeSingle();

    if (error) {
      console.error('[commission insert error]', error);
      return NextResponse.json({success:false,error:'Commission could not be recorded'},{status:503});
    }

    return NextResponse.json({
      success: true,
      data: {
        id: commission?.id,
        amount: fee,
        netPayout: jobAmount-fee,
        message: "Commission recorded",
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

    let result;
    if (Array.isArray(commissionIds) && commissionIds.length > 0) {
      // Pay specific commissions
      result=await supabaseAdmin
        .from('commissions')
        .update({ status: 'paid', paid_at: now })
        .in('id', commissionIds).eq('worker_id',workerId).eq('status','pending');
    } else {
      // Pay ALL pending commissions for this worker
      result=await supabaseAdmin
        .from('commissions')
        .update({ status: 'paid', paid_at: now })
        .eq('worker_id', workerId)
        .eq('status', 'pending');
    }

    if(result.error)return NextResponse.json({success:false,error:'Settlement update failed'},{status:503});
    return NextResponse.json({
      success: true,
      data: { message: 'Commissions marked as paid', paidAt: now },
    });
  } catch (error) {
    console.error('[commission PATCH error]', error);
    return NextResponse.json({ success: false, error: 'Failed to update commissions' }, { status: 500 });
  }
}
