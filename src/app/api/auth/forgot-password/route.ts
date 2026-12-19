import { NextRequest, NextResponse } from 'next/server';
import { normalizeEmail, isValidEmail } from '@/lib/password';
import { rateLimits, getClientIP } from '@/lib/rateLimit';

// POST /api/auth/forgot-password
// HONEST STUB: no email-sending provider is configured yet, so no
// reset link is generated or sent. This returns 501 instead of
// pretending an email went out. Wire a provider (Resend/SES/etc.),
// store a hashed single-use token with expiry, then send the link.

export async function POST(req: NextRequest) {
  const ip = getClientIP(req.headers);
  if (!rateLimits.auth(`forgot:${ip}`).allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many attempts. Please wait a minute.' },
      { status: 429 }
    );
  }
  const body = await req.json().catch(() => ({}));
  const email = normalizeEmail(body.email);
  if (!isValidEmail(email)) {
    return NextResponse.json(
      { success: false, error: 'Enter a valid email address' },
      { status: 400 }
    );
  }
  return NextResponse.json(
    {
      success: false,
      error:
        'Password reset by email is not available yet. Please contact Kaizy support to reset your password.',
      code: 'PASSWORD_RESET_NOT_CONFIGURED',
    },
    { status: 501 }
  );
}
