import { NextRequest, NextResponse } from 'next/server';
import { getSupabase } from '@/lib/supabase';
import { generateJWT, setSessionCookies } from '@/lib/auth';
import { verifyPassword, getDummyHash, normalizeEmail, isValidEmail } from '@/lib/password';
import { rateLimits, getClientIP } from '@/lib/rateLimit';
import { isDbConfigured, serviceUnavailable } from '@/lib/api-errors';

// POST /api/auth/login — email + password login (replaces OTP login).

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIP(req.headers);
    if (!rateLimits.auth(`login:${ip}`).allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many attempts. Please wait a minute.' },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const email = normalizeEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';

    if (!isValidEmail(email) || !password) {
      return NextResponse.json(
        { success: false, error: 'Email and password are required' },
        { status: 400 }
      );
    }
    if (!rateLimits.auth(`login:${email}`).allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many attempts. Please wait a minute.' },
        { status: 429 }
      );
    }
    if (!isDbConfigured()) {
      return serviceUnavailable('Login is temporarily unavailable. Please try again shortly.');
    }

    const supabase = getSupabase();
    const { data: user } = await supabase
      .from('users')
      .select('id, name, email, phone, user_type, password_hash, is_active')
      .eq('email', email)
      .maybeSingle();

    // Always run a scrypt verify (dummy hash when no account) so
    // response timing does not reveal registered emails.
    const ok = await verifyPassword(password, user?.password_hash || (await getDummyHash()));
    if (!user || !user.password_hash || !ok || user.is_active === false) {
      return NextResponse.json(
        { success: false, error: 'Invalid email or password' },
        { status: 401 }
      );
    }

    const role: 'worker' | 'hirer' = user.user_type === 'worker' ? 'worker' : 'hirer';
    const token = await generateJWT(user.id, user.phone || '', role, email);
    const response = NextResponse.json({
      success: true,
      isNewUser: false,
      userType: role,
      userId: user.id,
      user: { id: user.id, name: user.name, email, phone: user.phone, user_type: role },
    });
    setSessionCookies(response, token, role);
    return response;
  } catch (error) {
    console.error('[POST /api/auth/login error]', error);
    return serviceUnavailable('Login is temporarily unavailable. Please try again shortly.');
  }
}
