import { NextRequest, NextResponse } from 'next/server';
import { getSupabase } from '@/lib/supabase';

// ═══════════════════════════════════════════════════════
// GET /api/workers/nearby
// Invokes get_nearby_workers RPC with real distances & pricing
// ═══════════════════════════════════════════════════════

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const trade = searchParams.get('trade') || null;
    const lat = Number(searchParams.get('lat')?.trim() || NaN);
    const lng = Number(searchParams.get('lng')?.trim() || NaN);
    const radius = Number(searchParams.get('radius') ?? 20);
    const limit = Number(searchParams.get('limit') ?? 20);
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180 ||
        !Number.isInteger(radius) || radius < 1 || !Number.isInteger(limit) || limit < 1) {
      return NextResponse.json({ success: false, error: 'Valid location, radius and limit required' }, { status: 400 });
    }

    const supabase = getSupabase();

    // 1. Try get_nearby_workers RPC first
    const { data: rpcWorkers, error: rpcError } = await supabase.rpc('get_nearby_workers', {
      user_lat: lat,
      user_lng: lng,
      trade_filter: trade || null,
      radius_km: radius,
    });

    if (rpcError || !Array.isArray(rpcWorkers)) {
      return NextResponse.json({ success: false, error: 'Nearby search unavailable' }, { status: 503 });
    }
    const nearby = rpcWorkers.filter(w => w?.is_online === true && w.distance_km != null &&
      Number(w.distance_km) >= 0 && Number(w.distance_km) <= radius &&
      w.latitude != null && w.longitude != null && Math.abs(Number(w.latitude)) <= 90 &&
      Math.abs(Number(w.longitude)) <= 180);
    return NextResponse.json({
      success: true,
      data: {
          workers: nearby.slice(0, limit).map((w: {
            id: string;
            name: string;
            profile_photo: string | null;
            trade_primary: string;
            avg_rating: number;
            total_jobs: number;
            verification_lvl: number;
            is_online: boolean;
            upi_id: string | null;
            starting_price: number;
            cheapest_service: string;
            distance_km: number;
            eta_minutes: number;
            latitude: number;
            longitude: number;
          }) => ({
            id: w.id,
            name: w.name || 'Kaizy Captain',
            profile_photo: w.profile_photo,
            trade: w.trade_primary || 'electrician',
            trade_primary: w.trade_primary || 'electrician',
            rating: Number(w.avg_rating) || 4.8,
            totalJobs: Number(w.total_jobs) || 0,
            verification_lvl: Number(w.verification_lvl) || 0,
            verified: Number(w.verification_lvl) >= 1,
            is_online: w.is_online,
            rate: Number(w.starting_price) || 199,
            starting_price: Number(w.starting_price) || 199,
            cheapest_service: w.cheapest_service || 'General Service',
            distance: Number(w.distance_km),
            distance_km: Number(w.distance_km),
            eta: Number(w.eta_minutes),
            eta_minutes: Number(w.eta_minutes),
            lat: Number(w.latitude),
            lng: Number(w.longitude),
          })),
          total: nearby.length,
          center: { lat, lng },
      },
    });
  } catch {
    return NextResponse.json({ success: false, error: 'Nearby search unavailable' }, { status: 503 });
  }
}
