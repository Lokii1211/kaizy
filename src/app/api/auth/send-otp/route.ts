import { NextRequest, NextResponse } from 'next/server';
import { sendOTP, normalizePhone } from '@/lib/otp';
import { rateLimits, getClientIP } from '@/lib/rateLimit';
import { isDbConfigured, serviceUnavailable } from '@/lib/api-errors';

// ═══════════════════════════════════════════════════════
// POST /api/auth/send-otp
// Dispatches WhatsApp OTP via AiSensy (SMS fallback)
// ═══════════════════════════════════════════════════════

export async function POST(req: NextRequest) {
  try {
    const ip = getClientIP(req.headers);
    const rl = rateLimits.auth(ip);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many requests. Please wait a moment.' },
        { status: 429 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const rawPhone = body.phone;

    if (!rawPhone || typeof rawPhone !== 'string') {
      return NextResponse.json(
        { success: false, error: 'Phone number is required' },
        { status: 400 }
      );
    }

    const cleanPhone = normalizePhone(rawPhone);
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      return NextResponse.json(
        { success: false, error: 'Enter a valid 10-digit Indian mobile number' },
        { status: 400 }
      );
    }

    // Per-phone limit too: IP rotation must not enable OTP bombing.
    const phoneRl = rateLimits.otp(cleanPhone);
    if (!phoneRl.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many OTP requests. Please wait a moment.' },
        { status: 429 }
      );
    }

    if (!isDbConfigured()) {
      return serviceUnavailable('Login is temporarily unavailable. Please try again shortly.');
    }
    const result = await sendOTP(cleanPhone);

    if (!result.success) {
      if (result.error === 'rate_limited') {
        return NextResponse.json(
          { success: false, error: 'Too many OTP requests. Please try again after an hour.' },
          { status: 429 }
        );
      }
      // Unconfigured DB / hash secret / no delivery channel = 503 with a
      // readable reason, never a bare 500 or a leaked internal code.
      if (result.error === 'otp_unavailable' || result.error === 'otp_delivery_unavailable') {
        return serviceUnavailable('OTP service is temporarily unavailable. Please try again shortly.');
      }
      return NextResponse.json(
        { success: false, error: 'Failed to send OTP. Please try again.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      expiresIn: result.expiresIn || 600,
      channel: result.channel || 'whatsapp',
      message: 'OTP sent successfully to your WhatsApp number',
    });
  } catch (error) {
    console.error('[POST /api/auth/send-otp error]', error);
    if (!isDbConfigured() || (error instanceof Error && error.message.includes('Database not configured'))) {
      return serviceUnavailable('Login is temporarily unavailable. Please try again shortly.');
    }
    return NextResponse.json(
      { success: false, error: 'Failed to send OTP. Please try again.' },
      { status: 500 }
    );
  }
}
