import { NextRequest, NextResponse } from 'next/server';
import { getSupabase } from '@/lib/supabase';
import { generateJWT, setSessionCookies } from '@/lib/auth';
import { verifyPassword, getDummyHash, normalizeEmail, isValidEmail } from '@/lib/password';
import { rateLimits, getClientIP } from '@/lib/rateLimit';
import { isDbConfigured, serviceUnavailable } from '@/lib/api-errors';

// POST /api/auth/login — mobile or email + password. Never use client role hints.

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
    const email = normalizeEmail(body?.email);
    const byPhone=body?.phone!=null;
    const rawPhone=typeof body?.phone==="string"?body.phone.trim():"";
    const phone=rawPhone.replace(/[ ()-]/g,"").replace(/^(?:\+?91|0)(?=[6-9]\d{9}$)/,"");
    const valid=byPhone ? /^[6-9]\d{9}$/.test(phone) && !email : isValidEmail(email);
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!valid || !password) {
      return NextResponse.json(
        { success: false, error: 'Enter your mobile number or email and password' },
        { status: 400 }
      );
    }
    if (!rateLimits.auth(`login:${byPhone?"+91"+phone:email}`).allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many attempts. Please wait a minute.' },
        { status: 429 }
      );
    }
    if (!isDbConfigured()) {
      return serviceUnavailable('Login is temporarily unavailable. Please try again shortly.');
    }

    const supabase = getSupabase();
    const lookup = supabase
      .from('users')
      .select('id, name, email, phone, user_type, password_hash, is_active')
      .limit(2);
    // One legacy national-format row or one canonical row. Ambiguous matches fail closed.
    const {data:user,error}=await (byPhone
      ? lookup.in("phone",["+91"+phone,phone])
      : lookup.eq("email",email)).maybeSingle();
    if(error && error.code!=="PGRST116")return serviceUnavailable("Login temporarily unavailable.");

    // Always run a scrypt verify (dummy hash when no account) so
    // response timing does not reveal registered emails.
    const ok = await verifyPassword(password, user?.password_hash || (await getDummyHash()));
    if (error || !user || !user.password_hash || !ok || user.is_active !== true) {
      return NextResponse.json(
        { success: false, error: 'Invalid login details' },
        { status: 401 }
      );
    }

    const role: 'worker' | 'hirer' = user.user_type === 'worker' ? 'worker' : 'hirer';
    const token = await generateJWT(user.id, user.phone || '', role, user.email || undefined);
    const response = NextResponse.json({
      success: true,
      isNewUser: false,
      userType: role,
      userId: user.id,
      user: { id: user.id, name: user.name, email:user.email, phone: user.phone, user_type: role },
    });
    setSessionCookies(response, token, role);
    return response;
  } catch (error) {
    console.error('[POST /api/auth/login error]', error);
    return serviceUnavailable('Login is temporarily unavailable. Please try again shortly.');
  }
}
