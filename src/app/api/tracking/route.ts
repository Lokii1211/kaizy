import { NextRequest, NextResponse } from 'next/server';
import { getSupabase } from '@/lib/supabase';
import { getUserFromRequest } from '@/lib/auth';
import { generateNumericOtp } from '@/lib/otp';

// ═══════════════════════════════════════════════════════
// Kaizy — GPS TRACKING API (Supabase-persisted)
// All tracking state lives in tracking_sessions table.
// Workers POST location updates; hirers GET via this API
// or subscribe directly via Supabase Realtime.
// ═══════════════════════════════════════════════════════

function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function calculateHeading(fromLat: number, fromLng: number, toLat: number, toLng: number): number {
  const dLng = (toLng - fromLng) * Math.PI / 180;
  const y = Math.sin(dLng) * Math.cos(toLat * Math.PI / 180);
  const x = Math.cos(fromLat * Math.PI / 180) * Math.sin(toLat * Math.PI / 180) -
            Math.sin(fromLat * Math.PI / 180) * Math.cos(toLat * Math.PI / 180) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
}

export async function POST(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request.cookies);
    if (!user) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const { action } = body;
    const supabase = getSupabase();

    if(!body.bookingId || user.userType!=="worker") return NextResponse.json({success:false,error:"Assigned worker required"},{status:403});
    const {data:assigned}=await supabase.from("bookings").select("job_id,status,otp,quote_approved_at,scheduled_for")
      .eq("id",body.bookingId).eq("worker_id",user.sub).maybeSingle();
    if(assigned?.scheduled_for && Date.parse(assigned.scheduled_for)>Date.now()+(action==="start"?3600000:0) && action!=="update")return NextResponse.json({success:false,error:"Scheduled visit is not due yet"},{status:409});
    if(!assigned || !["accepted","en_route","arrived","in_progress"].includes(assigned.status)) {
      return NextResponse.json({success:false,error:"Active booking required"},{status:403});
    }
    const valid=(lat:number,lng:number)=>Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180;
    if (action === 'start') {
      const {bookingId,workerLat,workerLng}=body;
      const {data:job}=await supabase.from("jobs").select("latitude,longitude").eq("id",assigned.job_id).maybeSingle();
      const destLat=Number(job?.latitude),destLng=Number(job?.longitude);
      if(!["accepted","en_route"].includes(assigned.status) || job?.latitude==null || job?.longitude==null ||
         !valid(workerLat,workerLng) || !valid(destLat,destLng) || !assigned.otp){
        return NextResponse.json({success:false,error:"Valid worker GPS and booking destination required"},{status:400});
      }

      if (!bookingId) {
        return NextResponse.json({ success: false, error: 'bookingId required' }, { status: 400 });
      }

      // Only the authenticated worker can start their tracking session.
      if (user.userType !== 'worker') {
        return NextResponse.json({ success: false, error: 'Forbidden: workers only' }, { status: 403 });
      }
      const workerId = user.sub;

      const dist = haversine(workerLat, workerLng, destLat, destLng);
      const eta = Math.round(dist * 6 + 3);
      const heading = calculateHeading(workerLat, workerLng, destLat, destLng);
      const otp = assigned.otp;

      const { data, error } = await supabase
        .from('tracking_sessions')
        .upsert({
          booking_id: bookingId,
          worker_id: workerId,
          status: 'en_route',
          worker_lat: workerLat,
          worker_lng: workerLng,
          dest_lat: destLat,
          dest_lng: destLng,
          heading,
          speed_kmh: 0,
          eta_minutes: eta,
          otp,
          started_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }, { onConflict: 'booking_id' })
        .select()
        .single();

      if (error) {
        console.error('[tracking/start]', error);
        return NextResponse.json({ success: false, error: 'Failed to start tracking' }, { status: 500 });
      }

      return NextResponse.json({
        success: true,
        data: {
          bookingId, status: 'en_route',
          worker: { id: workerId, lat: workerLat, lng: workerLng },
          destination: { lat: destLat, lng: destLng },
          heading, speed: 0, eta,
          distanceKm: Math.round(dist * 100) / 100,
          startedAt: data.started_at,
        },
      });
    }

    // ── UPDATE WORKER GPS LOCATION (With Mock & Velocity Defense) ──
    if (action === 'update') {
      const { bookingId, lat, lng, speed = 0, isMock = false, is_mock = false } = body;
      if (!bookingId || !valid(lat,lng) || !Number.isFinite(speed) || speed<0 || speed>250 || assigned.status!=="en_route") {
        return NextResponse.json({ success: false, error: 'bookingId, lat, lng required' }, { status: 400 });
      }

      // Reject Mock GPS providers
      if (isMock || is_mock) {
        return NextResponse.json({ success: false, error: 'Mock location detected', code: 'mock_location_detected' }, { status: 403 });
      }

      const { data: session, error: fetchErr } = await supabase
        .from('tracking_sessions')
        .select('*')
        .eq('booking_id', bookingId).eq('worker_id',user.sub)
        .single();

      if (fetchErr || !session) {
        return NextResponse.json({ success: false, error: 'Tracking session not found' }, { status: 404 });
      }
      if (session.status !== 'en_route') {
        return NextResponse.json({ success: true, data: { status: session.status, message: 'Not en route' } });
      }

      // Velocity & Impossible Travel Check (R-02 defense)
      if (session.updated_at && session.worker_lat != null && session.worker_lng != null) {
        const timeDiffSeconds = Math.max(1, (Date.now() - new Date(session.updated_at).getTime()) / 1000);
        const distanceDeltaKm = haversine(session.worker_lat, session.worker_lng, lat, lng);
        const calculatedKmh = (distanceDeltaKm / timeDiffSeconds) * 3600;

        // Impossible speed for two-wheeler city transit (> 120 km/h)
        if (calculatedKmh > 120 && distanceDeltaKm > 0.5) {
          return NextResponse.json({
            success: false,
            error: 'Impossible velocity delta detected',
            code: 'teleportation_detected',
          }, { status: 403 });
        }
      }

      const dist = haversine(lat, lng, session.dest_lat, session.dest_lng);
      const eta = Math.max(1, Math.round(dist * 6 + 1));
      const heading = calculateHeading(session.worker_lat, session.worker_lng, lat, lng);
      const arrived = dist < 0.05; // < 50 metres

      const { data: updated, error: updateErr } = await supabase
        .from('tracking_sessions')
        .update({
          worker_lat: lat,
          worker_lng: lng,
          heading,
          speed_kmh: speed,
          eta_minutes: arrived ? 0 : eta,
          status: 'en_route',
          updated_at: new Date().toISOString(),
        })
        .eq('booking_id', bookingId).eq('worker_id',user.sub).eq('status','en_route').eq('updated_at',session.updated_at).select('id').maybeSingle();

      if (updateErr || !updated) return NextResponse.json({success:false,error:"Location update failed"},{status:503});

      return NextResponse.json({
        success: true,
        data: {
          bookingId, status: 'en_route',
          worker: { lat, lng, heading, speed: Math.round(speed) },
          eta: arrived ? 0 : eta,
          distanceKm: Math.round(dist * 100) / 100,
          arrived,
        },
      });
    }

    // ── VERIFY JOB-START OTP ──
    if (action === 'verify_otp') {
      const { bookingId, otp } = body;
      if(!assigned.quote_approved_at)return NextResponse.json({success:false,error:"Approve the quote first"},{status:409});

      const { data: session } = await supabase
        .from('tracking_sessions')
        .select('otp, status')
        .eq('booking_id', bookingId)
        .single();

      if (!session) {
        return NextResponse.json({ success: false, error: 'Session not found' }, { status: 404 });
      }
      if (assigned.status!=="arrived" || !assigned.otp || String(assigned.otp)!==String(otp) || String(session.otp)!==String(otp)) {
        return NextResponse.json({ success: false, error: 'Invalid OTP' }, { status: 400 });
      }

      const {data:updated,error}=await supabase.from("tracking_sessions")
        .update({status:"working",updated_at:new Date().toISOString()})
        .eq("booking_id",bookingId).eq("worker_id",user.sub).select("id").maybeSingle();
      if(error || !updated) return NextResponse.json({success:false,error:"Verification unavailable"},{status:503});

      return NextResponse.json({
        success: true,
        data: { bookingId, status: 'working', message: 'OTP verified. Job started!' },
      });
    }

    // Lifecycle changes must use the guarded booking status endpoint.
    if(action==="complete" || action==="status") return NextResponse.json({success:false,error:"Use booking status"},{status:409});
    return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
  } catch (e) {
    console.error('[tracking error]', e);
    return NextResponse.json({ success: false, error: 'Server error' }, { status: 500 });
  }
}

// GET: Fetch current tracking state for a booking
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const bookingId = searchParams.get('bookingId');

  if (!bookingId) {
    return NextResponse.json({ success: false, error: 'bookingId required' }, { status: 400 });
  }

  try {
    const supabase = getSupabase();
    const user = await getUserFromRequest(request.cookies);
    if(!user) return NextResponse.json({success:false,error:"Authentication required"},{status:401});

    const { data: session, error } = await supabase
      .from('tracking_sessions')
      .select('*, users!worker_id(name)')
      .eq('booking_id', bookingId)
      .single();

    if (error || !session) {
      return NextResponse.json({ success: false, error: 'Session not found' }, { status: 404 });
    }

    // Lookup booking to verify caller is party to this booking
    const { data: booking } = await supabase
      .from('bookings')
      .select('hirer_id, worker_id')
      .eq('id', bookingId)
      .single();

    if(!user || !booking || (booking.hirer_id!==user.sub && booking.worker_id!==user.sub) || booking.worker_id!==session.worker_id)
      return NextResponse.json({success:false,error:"Booking party required"},{status:403});
    const isHirer=booking.hirer_id===user.sub;

    const dist = haversine(session.worker_lat, session.worker_lng, session.dest_lat, session.dest_lng);

    return NextResponse.json({
      success: true,
      data: {
        bookingId: session.booking_id,
        status: session.status,
        worker: {
          id: session.worker_id,
          name: session.users?.name || 'Worker',
          lat: session.worker_lat,
          lng: session.worker_lng,
          heading: session.heading,
          speed: session.speed_kmh,
        },
        destination: { lat: session.dest_lat, lng: session.dest_lng },
        eta: session.eta_minutes,
        otp: isHirer ? session.otp : undefined,
        distanceKm: Math.round(dist * 100) / 100,
        startedAt: session.started_at,
        arrivedAt: session.arrived_at,
        completedAt: session.completed_at,
        updatedAt: session.updated_at,
      },
    });
  } catch (e) {
    console.error('[tracking/GET error]', e);
    return NextResponse.json({ success: false, error: 'Server error' }, { status: 500 });
  }
}
