import { NextRequest, NextResponse } from 'next/server';
import { getSupabase } from '@/lib/supabase';
import { generateJWT, setSessionCookies } from '@/lib/auth';
import { hashPassword, validatePassword, normalizeEmail, isValidEmail } from '@/lib/password';
import { normalizePhone } from '@/lib/otp';
import { rateLimits, getClientIP } from '@/lib/rateLimit';
import { isDbConfigured, serviceUnavailable } from '@/lib/api-errors';

// POST /api/auth/signup — create account with email + password.
// Password is stored only as a scrypt hash (migration 015).

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIP(req.headers);
    if (!rateLimits.auth(`signup:${ip}`).allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many attempts. Please wait a minute.' },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 100) : '';
    const email = normalizeEmail(body.email);
    const cleanPhone = normalizePhone(String(body.phone || ''));
    const userType: 'worker' | 'hirer' = body.userType === 'worker' ? 'worker' : 'hirer';

    if (!name) {
      return NextResponse.json({ success: false, error: 'Name is required' }, { status: 400 });
    }
    if (!isValidEmail(email)) {
      return NextResponse.json({ success: false, error: 'Enter a valid email address' }, { status: 400 });
    }
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      return NextResponse.json(
        { success: false, error: 'Enter a valid 10-digit Indian mobile number' },
        { status: 400 }
      );
    }
    const passwordError = validatePassword(body.password);
    if (passwordError) {
      return NextResponse.json({ success: false, error: passwordError }, { status: 400 });
    }
    if (!isDbConfigured()) {
      return serviceUnavailable('Sign up is temporarily unavailable. Please try again shortly.');
    }

    const supabase = getSupabase();
    const e164Phone = `+91${cleanPhone}`;

    const { data: existing } = await supabase
      .from('users')
      .select('id, email, phone, password_hash')
      .or(`email.eq.${email},phone.eq.${e164Phone},phone.eq.${cleanPhone}`)
      .limit(1)
      .maybeSingle();

    const passwordHash = await hashPassword(body.password);

    let user;
    if (existing) {
      if (existing.password_hash) {
        return NextResponse.json(
          { success: false, error: 'Account already exists. Please log in.' },
          { status: 409 }
        );
      }
      // Legacy OTP-era account without a password: claim it by setting
      // email + password on the existing row (same phone).
      const { data, error } = await supabase
        .from('users')
        .update({
          name,
          email,
          password_hash: passwordHash,
          password_set_at: new Date().toISOString(),
          user_type: userType,
        })
        .eq('id', existing.id)
        .select()
        .single();
      if (error || !data) {
        console.error('[signup] claim error:', error);
        return serviceUnavailable('Could not create account. Please try again shortly.');
      }
      user = data;
    } else {
      const { data, error } = await supabase
        .from('users')
        .insert({
          name,
          email,
          phone: e164Phone,
          password_hash: passwordHash,
          password_set_at: new Date().toISOString(),
          user_type: userType,
          language: 'en',
          is_active: true,
        })
        .select()
        .single();
      if (error || !data) {
        if (error?.code === '23505') {
          return NextResponse.json(
            { success: false, error: 'Account already exists. Please log in.' },
            { status: 409 }
          );
        }
        console.error('[signup] create error:', error);
        return serviceUnavailable('Could not create account. Please try again shortly.');
      }
      user = data;
    }

    // Role-specific signup fields (best-effort; never block account creation)
    try {
      if (userType === 'worker') {
        const skills = Array.isArray(body.skills)
          ? body.skills.filter((s: unknown) => typeof s === 'string').slice(0, 6)
          : [];
        if (skills.length > 0) {
          await supabase.from('worker_profiles').upsert({
            id: user.id,
            trade_primary: skills[0],
            experience_years: Math.min(Math.max(parseInt(body.experienceYears) || 0, 0), 60),
            is_online: false,
            is_available: false, // goes live after onboarding/KYC
            updated_at: new Date().toISOString(),
          });
        }
      } else {
        const addr = [body.address, body.city].filter((v: unknown) => typeof v === 'string' && v.trim()).join(', ').trim();
        if (addr) {
          await supabase.from('saved_locations').upsert(
            { user_id: user.id, label: 'Home', address: addr, landmark: '', is_primary: true, is_default: true },
            { onConflict: 'user_id,label' }
          );
        }
      }
    } catch (e) {
      console.error('[signup] role profile save (non-blocking):', e);
    }

    const role: 'worker' | 'hirer' = user.user_type === 'worker' ? 'worker' : 'hirer';
    const token = await generateJWT(user.id, e164Phone, role, email);
    const response = NextResponse.json({
      success: true,
      isNewUser: true,
      userType: role,
      userId: user.id,
      user: { id: user.id, name: user.name, email, phone: user.phone, user_type: role },
    });
    setSessionCookies(response, token, role);
    return response;
  } catch (error) {
    console.error('[POST /api/auth/signup error]', error);
    return serviceUnavailable('Sign up is temporarily unavailable. Please try again shortly.');
  }
}
