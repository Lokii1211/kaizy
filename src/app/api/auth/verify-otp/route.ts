import { NextResponse } from 'next/server';

// OTP login has been replaced by email + password authentication.
// These endpoints are intentionally disabled (410 Gone) so no client
// can fall back to the old flow. Use /api/auth/signup and
// /api/auth/login instead. (Booking start-OTP is a separate flow and
// is unaffected.)
export async function POST() {
  return NextResponse.json(
    {
      success: false,
      error: 'OTP login is no longer available. Please log in with email and password.',
      code: 'OTP_AUTH_REMOVED',
    },
    { status: 410 }
  );
}
