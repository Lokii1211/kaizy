// Kaizy — Razorpay Payment Service
// Handles UPI escrow payments, order creation, verification, and refunds

import crypto from "crypto";

const RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || "";
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || "";
const razorpayConfigured = Boolean(RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET);
const PLATFORM_FEE_PERCENT = 10; // 10% platform fee

interface CreateOrderParams {
  bookingId: string;
  amount: number; // in INR (will be converted to paise)
  workerName: string;
  hirerName: string;
  description: string;
}

interface OrderResult {
  orderId: string;
  amount: number;
  amountPaise: number;
  currency: string;
  platformFee: number;
  workerPayout: number;
  receipt: string;
  status: string;
  razorpayKeyId: string;
}

interface VerifyPaymentParams {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

// Create Razorpay order for escrow payment
export async function createEscrowOrder(params: CreateOrderParams): Promise<OrderResult> {
  const { bookingId, amount, workerName, description } = params;
  const amountPaise = Math.round(amount * 100);
  const platformFee = Math.round(amount * PLATFORM_FEE_PERCENT / 100);
  const workerPayout = amount - platformFee;

  if (!razorpayConfigured) {
    // Fail closed in production; mock orders are a dev-only convenience.
    if (process.env.NODE_ENV === "production") {
      throw new Error("Razorpay is not configured");
    }
    return createMockOrder(bookingId, amount, platformFee, workerPayout);
  }

  try {
    const response = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString("base64")}`,
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency: "INR",
        receipt: `KON-${bookingId}`,
        notes: {
          booking_id: bookingId,
          worker_name: workerName,
          platform_fee: platformFee,
          worker_payout: workerPayout,
          description,
        },
      }),
    });

    if (!response.ok) {
      if (process.env.NODE_ENV === "production") {
        throw new Error(`Razorpay order failed: ${response.status}`);
      }
      console.warn("[KaizyPay] Razorpay API unavailable, using mock order (dev only)");
      return createMockOrder(bookingId, amount, platformFee, workerPayout);
    }

    const order = await response.json();
    return {
      orderId: order.id,
      amount,
      amountPaise,
      currency: "INR",
      platformFee,
      workerPayout,
      receipt: order.receipt,
      status: order.status,
      razorpayKeyId: RAZORPAY_KEY_ID,
    };
  } catch (error) {
    if (process.env.NODE_ENV === "production") throw error;
    console.warn("[KaizyPay] Razorpay connection failed, using mock (dev only):", error);
    return createMockOrder(bookingId, amount, platformFee, workerPayout);
  }
}

// Verify payment signature from Razorpay
export function verifyPaymentSignature(params: VerifyPaymentParams): boolean {
  if (!RAZORPAY_KEY_SECRET) return false;
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = params;

  const body = `${razorpay_order_id}|${razorpay_payment_id}`;
  const expectedSignature = crypto
    .createHmac("sha256", RAZORPAY_KEY_SECRET)
    .update(body)
    .digest("hex");

  const a = Buffer.from(expectedSignature);
  const b = Buffer.from(String(razorpay_signature || ""));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Calculate escrow breakdown
export function calculateEscrow(amount: number) {
  const platformFee = Math.round(amount * PLATFORM_FEE_PERCENT / 100);
  const gst = Math.round(platformFee * 18 / 100); // 18% GST on platform fee
  const insurance = 5; // ₹5 per-job micro-insurance
  const workerPayout = amount - platformFee;
  const totalPayable = amount + gst + insurance;

  return {
    serviceAmount: amount,
    platformFee,
    platformFeePercent: PLATFORM_FEE_PERCENT,
    gst,
    insurance,
    workerPayout,
    totalPayable,
  };
}

// Initiate UPI settlement to worker (T+0 same-day)
export async function initiateWorkerPayout(params: {
  workerId: string;
  amount: number;
  upiId: string;
  bookingId: string;
}) {
  const { workerId, amount, upiId, bookingId } = params;

  // Payouts API is NOT integrated. Never report a fake payout as
  // processing in production — fail closed until Route/X is wired.
  if (process.env.NODE_ENV === "production") {
    return {
      success: false,
      payoutId: null,
      amount,
      upiId,
      status: "not_configured",
      estimatedArrival: null,
      error: "Payouts are not configured",
    };
  }
  console.log(`[KaizyPay][dev] Simulated payout ₹${amount} to ${upiId} (Worker: ${workerId}, Booking: ${bookingId})`);
  return {
    success: true,
    payoutId: `pout_dev_${Date.now()}`,
    amount,
    upiId,
    status: "processing",
    estimatedArrival: "< 4 hours",
  };
}

// Mock order for development (when Razorpay keys not configured)
function createMockOrder(bookingId: string, amount: number, platformFee: number, workerPayout: number): OrderResult {
  return {
    orderId: `order_mock_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    amount,
    amountPaise: amount * 100,
    currency: "INR",
    platformFee,
    workerPayout,
    receipt: `KON-${bookingId}`,
    status: "created",
    razorpayKeyId: RAZORPAY_KEY_ID,
  };
}
