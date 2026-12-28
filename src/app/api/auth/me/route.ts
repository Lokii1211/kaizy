import { NextRequest, NextResponse } from 'next/server';
import { getSupabase } from '@/lib/supabase';
import { getUserFromRequest } from '@/lib/auth';
import { normalizeEmail,isValidEmail,verifyPassword } from '@/lib/password';
import { rateLimits } from '@/lib/rateLimit';

// ═══════════════════════════════════════════════════════
// GET /api/auth/me
// Returns current authenticated user from JWT
// Includes worker_profile if user is a worker
// ═══════════════════════════════════════════════════════

export async function GET(req: NextRequest) {
  try {
    const jwtPayload = await getUserFromRequest(req.cookies);

    if (!jwtPayload) {
      return NextResponse.json(
        { success: false, error: 'Not authenticated' },
        { status: 401 }
      );
    }

    const supabaseAdmin = getSupabase();

    const { data: user, error } = await supabaseAdmin
      .from('users')
      .select('*')
      .eq('id', jwtPayload.sub)
      .single();

    if (error || !user) {
      return NextResponse.json(
        { success: false, error: 'User not found' },
        { status: 404 }
      );
    }

    // If worker, also fetch worker profile
    let workerProfile = null;
    if (user.user_type === 'worker') {
      const { data: wp } = await supabaseAdmin
        .from('worker_profiles')
        .select('*')
        .eq('id', user.id)
        .single();
      workerProfile = wp;
    }

    return NextResponse.json({
      success: true,
      data: {
        id: user.id,
        phone: user.phone,
        name: user.name,
        email: user.email ?? null,
        company_name: user.company_name ?? null,
        user_type: user.user_type,
        userType: user.user_type,
        profile_photo: user.profile_photo,
        language: user.language,
        notification_prefs: user.notification_prefs,
        created_at: user.created_at,
        is_active: user.is_active,
        // Top-level worker fields for easy access by AuthStore
        trade: workerProfile?.trade_primary || null,
        kaizy_score: workerProfile?.kaizy_score || null,
        verified: workerProfile?.aadhaar_verified || false,
        // Worker-specific nested profile
        worker_profile: workerProfile ? {
          trade_primary: workerProfile.trade_primary,
          verification_lvl: workerProfile.verification_lvl,
          cert_verified: workerProfile.cert_verified,
          experience_years: workerProfile.experience_years,
          is_online: workerProfile.is_online,
          avg_rating: workerProfile.avg_rating,
          total_jobs: workerProfile.total_jobs,
          completion_rate: workerProfile.completion_rate,
          kaizy_score: workerProfile.kaizy_score,
          aadhaar_verified: workerProfile.aadhaar_verified,
          upi_id: workerProfile.upi_id,
          availability_days: workerProfile.availability_days?.map((d:string)=>d.toLowerCase()),
          available_from: workerProfile.available_from,
          available_to: workerProfile.available_to,
          night_available: workerProfile.night_available,
        } : null,
      },
    });
  } catch (error) {
    console.error('[auth/me error]', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch user' },
      { status: 500 }
    );
  }
}

// ═══════════════════════════════════════════════════════
// PATCH /api/auth/me
// Update profile: name, email, company, language, city
// Also updates worker_profile fields when relevant
// ═══════════════════════════════════════════════════════
export async function PATCH(req: NextRequest) {
  try {
    const jwtPayload = await getUserFromRequest(req.cookies);
    if (!jwtPayload?.sub) {
      return NextResponse.json({ success: false, error: 'Not authenticated' }, { status: 401 });
    }

    const body = await req.json();
    const {
      name, email, company_name, language, city,
      // Worker-specific
      upi_id, phone_secondary,
    } = body;

    const supabaseAdmin = getSupabase();
    const userId = jwtPayload.sub;

    // Build users table update
    const userUpdate: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (name !== undefined) {
      if(typeof name!=="string"||!name.trim()||name.trim().length>100)return NextResponse.json({success:false,error:"Invalid name"},{status:400});
      userUpdate.name=name.trim();
    }
    if(email!==undefined){
      const normalized=normalizeEmail(email);
      if(!isValidEmail(normalized))return NextResponse.json({success:false,error:"Invalid email"},{status:400});
      if(!rateLimits.auth("profile-email:"+userId).allowed)return NextResponse.json({success:false,error:"Too many attempts"},{status:429});
      const {data:current,error}=await supabaseAdmin.from("users").select("email,password_hash").eq("id",userId).maybeSingle();
      if(error||!current)return NextResponse.json({success:false,error:"Profile unavailable"},{status:503});
      if(normalized!==normalizeEmail(current.email)){
        if(typeof body.currentPassword!=="string"||body.currentPassword.length>128||!await verifyPassword(body.currentPassword,current.password_hash))return NextResponse.json({success:false,error:"Current password required"},{status:403});
        userUpdate.email=normalized;
      }
    }
    if(company_name!==undefined){
      if(typeof company_name!=="string"||company_name.trim().length>150)return NextResponse.json({success:false,error:"Invalid company"},{status:400});
      userUpdate.company_name=company_name.trim()||null;
    }
    if (language !== undefined) userUpdate.language = language;
    if (city !== undefined) userUpdate.city = city.trim() || null;
    if (phone_secondary !== undefined) userUpdate.phone_secondary = phone_secondary.trim() || null;

    if (Object.keys(userUpdate).length > 1) {
      const { error: userErr } = await supabaseAdmin
        .from('users')
        .update(userUpdate)
        .eq('id', userId);
      if (userErr) {
        console.error('[profile PATCH] users update error:', userErr);
        return NextResponse.json({ success: false, error: 'Failed to update profile' }, { status: 500 });
      }
    }

    // Worker-specific updates
    if (upi_id !== undefined && (jwtPayload.userType !== 'worker' || typeof upi_id !== 'string' || upi_id.length>100 || (upi_id.trim() && !/^[^\s@]+@[^\s@]+$/.test(upi_id.trim()))))return NextResponse.json({success:false,error:'Invalid UPI details'},{status:400});
    if (jwtPayload.userType === 'worker' && upi_id !== undefined) {
      const { data: saved, error } = await supabaseAdmin
        .from('worker_profiles')
        .update({ upi_id: upi_id.trim() || null, updated_at: new Date().toISOString() })
        .eq('id', userId).select('id').maybeSingle();
      if (error || !saved) return NextResponse.json({success:false,error:'Could not save UPI'}, {status:503});
    }

    return NextResponse.json({ success: true, message: 'Profile updated successfully' });
  } catch (error) {
    console.error('[auth/me PATCH error]', error);
    return NextResponse.json({ success: false, error: 'Failed to update profile' }, { status: 500 });
  }
}
