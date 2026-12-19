import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin, findNearbyWorkers } from '@/lib/supabase';
import { getUserFromRequest } from '@/lib/auth';
import { rateLimits, getClientIP } from '@/lib/rateLimit';
import { dbUnavailableIfUnconfigured, dbErrorResponse, serviceUnavailable } from '@/lib/api-errors';

const SOS_FALLBACK =
  'Emergency dispatch is temporarily unavailable. If this is a life-threatening emergency, call 112 now. Otherwise please try again in a moment.';

// ═══════════════════════════════════════════════════════
// POST /api/sos
// SOS BOOKING — Find nearest workers, create job, alert them
// This is the RAPIDO-style instant booking
// ═══════════════════════════════════════════════════════

export async function POST(req: NextRequest) {
  try {
    // Rate limit: 3 SOS requests per minute per IP (prevent spam)
    const ip = getClientIP(req.headers);
    const rl = rateLimits.sos(ip);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many SOS requests. Please wait a moment.' },
        { status: 429, headers: { 'Retry-After': String(Math.ceil(rl.retryAfterMs / 1000)) } }
      );
    }

    const jwt = await getUserFromRequest(req.cookies);
    if (!jwt) {
      return NextResponse.json({ success: false, error: 'Login required' }, { status: 401 });
    }

    const {
      trade,
      problemType,
      description,
      latitude,
      longitude,
      address,
      landmark,
      photos = [],
    } = (await req.json().catch(() => ({}))) || {};

    if (!trade) {
      return NextResponse.json({ success: false, error: 'Trade is required' }, { status: 400 });
    }
    const unavailable = dbUnavailableIfUnconfigured(SOS_FALLBACK);
    if (unavailable) return unavailable;

    const lat = latitude || 11.0168;
    const lng = longitude || 76.9558;

    // ── 1. Create job record ──
    const { data: job, error: jobError } = await supabaseAdmin
      .from('jobs')
      .insert({
        hirer_id: jwt.sub,
        trade,
        problem_type: problemType || 'general',
        description: description || '',
        latitude: lat,
        longitude: lng,
        address: address || '',
        landmark: landmark || '',
        job_type: 'sos',
        urgency: 'emergency',
        status: 'searching',
        photos,
        expires_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      })
      .select()
      .single();

    if (jobError || !job) {
      console.error('[sos] job creation failed:', jobError);
      return serviceUnavailable(SOS_FALLBACK);
    }

    // ── 2. Find nearest 10 workers ──
    const nearbyWorkers = await findNearbyWorkers(trade, lat, lng, 15, 10);

    if (nearbyWorkers.length === 0) {
      // Update job status
      await supabaseAdmin.from('jobs').update({ status: 'no_workers' }).eq('id', job.id);

      return NextResponse.json({
        success: true,
        data: {
          jobId: job.id,
          status: 'no_workers',
          workersFound: 0,
          message: 'No workers available right now. Try posting a job for later.',
        },
      });
    }

    // ── 3. Create job_alerts for each worker ──
    const alerts = nearbyWorkers.map(w => ({
      job_id: job.id,
      worker_id: w.id,
      status: 'pending',
      expires_at: new Date(Date.now() + 45 * 1000).toISOString(), // 45-second timeout
    }));

    const { data: insertedAlerts, error: alertError } = await supabaseAdmin
      .from('job_alerts')
      .insert(alerts)
      .select('id, worker_id');

    if (alertError) {
      console.error('[sos] alert creation failed:', alertError);
    }

    // Map worker → alert ID so Accept buttons can hit /api/jobs/accept directly
    const alertIdMap: Record<string, string> = {};
    for (const a of insertedAlerts || []) {
      alertIdMap[a.worker_id] = a.id;
    }

    // ── 4. Create notifications for each worker ──
    const notifications = nearbyWorkers.map(w => ({
      user_id: w.id,
      type: 'EMERGENCY_ALERT',
      title: `🆘 Emergency ${trade.replace('_', ' ')} job nearby!`,
      body: `${address || 'Nearby location'} · ₹49 visit charge`,
      data: {
        jobId: job.id,
        alertId: alertIdMap[w.id],
        trade,
        problemType: problemType || 'general',
        latitude: lat,
        longitude: lng,
        distance: w.distance,
      },
    }));

    await supabaseAdmin.from('notifications').insert(notifications);

    // ── 5. TODO: Send FCM push notifications ──
    // This requires Firebase Admin SDK + worker FCM tokens
    // For now, workers see alerts via polling/realtime

    // ── 6. Update job status ──
    await supabaseAdmin
      .from('jobs')
      .update({ status: 'alerting' })
      .eq('id', job.id);

    return NextResponse.json({
      success: true,
      data: {
        jobId: job.id,
        status: 'alerting',
        workersAlerted: nearbyWorkers.length,
        nearestWorker: {
          name: nearbyWorkers[0].users?.name || 'Worker',
          distance: nearbyWorkers[0].distance,
          eta: nearbyWorkers[0].eta,
          rating: Number(nearbyWorkers[0].avg_rating),
        },
        expiresAt: new Date(Date.now() + 45 * 1000).toISOString(),
        message: `${nearbyWorkers.length} workers alerted. First response expected in ~${nearbyWorkers[0].eta} minutes.`,
      },
    });
  } catch (error) {
    console.error('[sos] error:', error);
    // Safety path: never a bare 500 — always the fallback guidance.
    return serviceUnavailable(SOS_FALLBACK);
  }
}

// ── GET: Check SOS job status ──
export async function GET(req: NextRequest) {
  try {
    const jwt = await getUserFromRequest(req.cookies);
    if (!jwt?.sub) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    const jobId = req.nextUrl.searchParams.get('jobId');
    if (!jobId) {
      return NextResponse.json({ success: false, error: 'jobId required' }, { status: 400 });
    }

    const { data: job } = await supabaseAdmin
      .from('jobs')
      .select('*')
      .eq('id', jobId)
      .single();

    if (!job) {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }

    // Check if any worker accepted
    const { data: booking } = await supabaseAdmin
      .from('bookings')
      .select('*, worker:users!bookings_worker_id_fkey(id, name, phone, profile_photo)')
      .eq('job_id', jobId)
      .neq('status', 'cancelled')
      .single();

    // Check alerts status
    const { data: alerts } = await supabaseAdmin
      .from('job_alerts')
      .select('id, worker_id, status')
      .eq('job_id', jobId);

    const isHirer = jwt.sub === job.hirer_id;
    if (!isHirer && jwt.sub !== booking?.worker_id) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    const accepted = alerts?.filter(a => a.status === 'accepted').length || 0;
    const pending = alerts?.filter(a => a.status === 'pending').length || 0;
    const expired = alerts?.filter(a => a.status === 'expired').length || 0;

    return NextResponse.json({
      success: true,
      data: {
        jobId,
        jobStatus: job.status,
        booking: booking ? {
          bookingId: booking.id,
          status: booking.status,
          otp: isHirer ? booking.otp : undefined,
          worker: booking.worker,
          visitCharge: booking.visit_charge,
        } : null,
        alerts: { total: alerts?.length || 0, accepted, pending, expired },
      },
    });
  } catch (error) {
    console.error('[sos/status] error:', error);
    return dbErrorResponse(error, 'Failed to check SOS status. Please try again.');
  }
}
