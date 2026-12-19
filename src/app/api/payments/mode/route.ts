import { NextResponse } from 'next/server';
import { getRazorpayMode, isTestMode } from '@/lib/razorpay';

// GET /api/payments/mode — lets the checkout UI label dummy/test
// payments clearly before the user pays. No secrets exposed.
export async function GET() {
  return NextResponse.json({
    success: true,
    data: { mode: getRazorpayMode(), testMode: isTestMode() },
  });
}
