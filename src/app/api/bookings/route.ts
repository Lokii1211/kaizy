import { NextRequest, NextResponse } from 'next/server';
import { getSupabase } from '@/lib/supabase';
import { getUserFromRequest } from '@/lib/auth';

// ═══════════════════════════════════════
// GET /api/bookings — Fetch user's bookings list
// Requires authentication — always filters by the calling user's ID
// Supports: status filter, role filter, pagination
// ═══════════════════════════════════════

export async function GET(req: NextRequest) {
  try {
    const supabaseAdmin = getSupabase();

    // Resolve current user from JWT cookie
    const jwtPayload = await getUserFromRequest(req.cookies);
    const { searchParams } = new URL(req.url);
    const limit = Math.min(Number(searchParams.get('limit')) || 20, 100);
    const statusFilter = searchParams.get('status');
    const roleOverride = searchParams.get('role'); // 'worker' to see jobs as worker

    if (!jwtPayload) return NextResponse.json({success:false,error:"Sign in required"},{status:401});

    const userId = jwtPayload.sub;
    const isWorker = jwtPayload.userType === 'worker';

    let query = supabaseAdmin
      .from('bookings')
      .select(`
        id,job_id,worker_id,hirer_id,status,created_at,scheduled_for,total_amount,payment_status,checkout_mode,
        jobs(trade,description,address)
      `)
      .order('created_at', { ascending: false })
      .limit(limit);

    // Always scope to the authenticated user
    if (isWorker) {
      query = query.eq('worker_id', userId);
    } else {
      query = query.eq('hirer_id', userId);
    }

    if (statusFilter === 'active') {
      query = query.in('status', ['pending','scheduled','accepted','in_progress','matched','en_route','arrived','quote_sent','quote_rejected']);
    } else if (statusFilter === 'completed') {
      query = query.eq('status', 'completed');
    } else if (statusFilter === 'cancelled') {
      query = query.eq('status', 'cancelled');
    }

    const { data, error } = await query;

    if (error) {
      console.error('[bookings list error]', error);
      return NextResponse.json({success:false,error:'Could not load bookings'},{status:503});
    }

    // Check which completed bookings already have a review
    const completedIds = (data || []).filter(b => b.status === 'completed').map(b => b.id);
    let reviewedSet = new Set<string>();
    if (completedIds.length > 0) {
      const { data: reviews } = await supabaseAdmin
        .from('reviews')
        .select('booking_id')
        .in('booking_id', completedIds);
      reviewedSet = new Set((reviews || []).map(r => r.booking_id).filter(Boolean));
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const enriched = (data || []).map((b: any) => ({
      ...b,
      trade:b.jobs?.trade || "",
      description:b.jobs?.description || "",
      has_review: reviewedSet.has(b.id),
    }));

    return NextResponse.json({ success: true, data: enriched });
  } catch (error) {
    console.error('[bookings error]', error);
    return NextResponse.json({success:false,error:'Could not load bookings'},{status:503});
  }
}
