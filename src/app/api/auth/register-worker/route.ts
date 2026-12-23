import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getUserFromRequest } from '@/lib/auth';

// ═══════════════════════════════════════════════════════
// POST /api/auth/register-worker
// Creates worker_profile for authenticated user
// Called from worker onboarding flow
// ═══════════════════════════════════════════════════════

export async function POST(req: NextRequest) {
  try {
    const jwt = await getUserFromRequest(req.cookies);
    const body = await req.json();

    const {
      name,
      trade,
      experience = 0,
      bio = '',
      upiId = '',
      latitude,
      longitude,
      serviceRadius = 10,
      availabilityDays = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],
      availableFrom = '08:00',
      availableTo = '20:00',
      nightAvailable = false,
      pricing = [],  // Array of { trade, problem_type, price_min, price_max }
    } = body;

    if (!trade) {
      return NextResponse.json(
        { success: false, error: 'Trade is required' },
        { status: 400 }
      );
    }

    // Enforce authenticated JWT session
    const userId = jwt?.sub;

    if (!userId) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated. Please login first.' },
        { status: 401 }
      );
    }

    if(jwt?.userType!=="worker")return NextResponse.json({success:false,error:"Worker account required"},{status:403});
    if(typeof name!=="string" || !name.trim() || typeof trade!=="string" || !/^[a-z0-9_ -]{1,60}$/i.test(trade) ||
       !Array.isArray(availabilityDays) || !availabilityDays.length || availabilityDays.some(d=>typeof d!=="string" || !/^(mon|tue|wed|thu|fri|sat|sun)$/i.test(d)) ||
       !Array.isArray(pricing) || pricing.length>100 || pricing.some(row=>!row || !row.problem_type || !Number.isFinite(row.price_min) || row.price_min<0 || !Number.isFinite(row.price_max) || row.price_max<row.price_min)){
      return NextResponse.json({success:false,error:"Check name, service, work days and prices"},{status:400});
    }
    const {error:userError}=await supabaseAdmin
      .from('users')
      .update({
        name:name.trim().slice(0,100),
      })
      .eq('id', userId);

    if(userError)return NextResponse.json({success:false,error:"Profile not saved"},{status:503});
    // ── 2. Create or update worker_profile ──
    const { error: wpError } = await supabaseAdmin
      .from('worker_profiles')
      .upsert({
        id: userId,
        trade_primary: trade,
        experience_years: experience,
        bio,
        upi_id: upiId,
        latitude: latitude || null,
        longitude: longitude || null,
        service_radius_km: serviceRadius,
        availability_days: availabilityDays.map(d=>d.toLowerCase()),
        available_from: availableFrom,
        available_to: availableTo,
        night_available: nightAvailable,
        is_online: false,
        is_available: true,

        updated_at: new Date().toISOString(),
      });

    if (wpError) {
      console.error('[register-worker] worker_profile error:', wpError);
      return NextResponse.json(
        { success: false, error: 'Failed to create worker profile' },
        { status: 500 }
      );
    }

    // ── 3. Save per-problem-type pricing ──
    if (pricing.length > 0) {
      const pricingRows = pricing.map((p: { trade: string; problem_type: string; price_min: number; price_max: number }) => ({
        worker_id: userId,
        trade,
        problem_type: p.problem_type,
        price_min: p.price_min,
        price_max: p.price_max,
      }));

      const { error: priceError } = await supabaseAdmin
        .from('worker_pricing')
        .upsert(pricingRows,{onConflict:"worker_id,trade,problem_type"});

      if (priceError) {
        console.error('[register-worker] pricing error:', priceError);
        return NextResponse.json({success:false,error:"Profile saved. Please retry pricing."},{status:503});
      }
    }

    return NextResponse.json({
      success: true,
      data: { userId, trade, pricingSaved: pricing.length },
    });
  } catch (error) {
    console.error('[register-worker] error:', error);
    return NextResponse.json(
      { success: false, error: 'Registration failed' },
      { status: 500 }
    );
  }
}
