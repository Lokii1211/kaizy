// Kaizy — Razorpay Payment Service
// Handles UPI escrow payments, order creation, verification, and refunds

import crypto from "crypto";

const RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || "";
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || "";
const razorpayConfigured = Boolean(RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET);
const PLATFORM_FEE_PERCENT = 10; // 10% platform fee

// ── Payment mode ──────────────────────────────────────────────
// dummy : no Razorpay account needed; simulated checkout, NO real
//         money moves. On when RAZORPAY_DUMMY_MODE=true, or in dev
//         when no keys are configured.
// test  : Razorpay test keys (rzp_test_…) — real checkout UI, test
//         cards/UPI only, no real money.
// live  : Razorpay live keys (rzp_live_…).
export type RazorpayMode = "dummy" | "test" | "live" | "unconfigured";

export function getRazorpayMode(): RazorpayMode {
  if (process.env.RAZORPAY_DUMMY_MODE === "true") return "dummy";
  if (!razorpayConfigured) {
    return process.env.NODE_ENV === "production" ? "unconfigured" : "dummy";
  }
  if (RAZORPAY_KEY_ID.startsWith("rzp_test_")) return "test";
  if (RAZORPAY_KEY_ID.startsWith("rzp_live_")) return "live";
  return "unconfigured";
}

export function isTestMode(): boolean {
  const mode = getRazorpayMode();
  return mode === "dummy" || mode === "test";
}

// Secret used to sign/verify DUMMY payments. In production dummy mode
// must set RAZORPAY_DUMMY_SECRET explicitly; dev gets a fixed fallback
// so the flow works out of the box locally.
function dummySecret(): string {
  if (process.env.RAZORPAY_DUMMY_SECRET) return process.env.RAZORPAY_DUMMY_SECRET;
  return process.env.NODE_ENV === "production" ? "" : "kaizy-dummy-secret-dev-only";
}

export function signDummyPayment(orderId: string, paymentId: string): string {
  return crypto
    .createHmac("sha256", dummySecret())
    .update(`${orderId}|${paymentId}`)
    .digest("hex");
}

export function isDummyOrderId(orderId: string): boolean {
  return orderId.startsWith("order_dummy_");
}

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
  mode: RazorpayMode;
  testMode: boolean;
  // Dummy mode only: simulated payment the client "completes" and
  // sends back to /api/payments/verify. Clearly labelled, no money.
  dummyPayment?: { paymentId: string; signature: string };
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

  const mode = getRazorpayMode();
  if (mode === "dummy") {
    return createDummyOrder(bookingId, amount, platformFee, workerPayout);
  }
  if (mode === "unconfigured") {
    throw new Error("Razorpay is not configured");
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
      throw new Error(`Razorpay order failed: ${response.status}`);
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
      mode,
      testMode: mode === "test",
    };
  } catch (error) {
    console.error("[KaizyPay] Razorpay order creation failed:", error);
    throw error;
  }
}

// Verify payment signature from Razorpay
export function verifyPaymentSignature(params: VerifyPaymentParams): boolean {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = params;

  // Dummy orders verify against the dummy secret — and only while
  // dummy mode is actually enabled, so a dummy signature can never
  // settle a booking once real keys are live.
  if (isDummyOrderId(razorpay_order_id)) {
    if (getRazorpayMode() !== "dummy" || !dummySecret()) return false;
    const expected = signDummyPayment(razorpay_order_id, razorpay_payment_id);
    const a = Buffer.from(expected);
    const b = Buffer.from(String(razorpay_signature || ""));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  if (!["test","live"].includes(getRazorpayMode())) return false;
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

// Dummy order — simulated checkout, NO real money moves. The client
// shows a clearly-labelled TEST checkout and returns dummyPayment to
// /api/payments/verify, which checks the HMAC signature above.
function createDummyOrder(bookingId: string, amount: number, platformFee: number, workerPayout: number): OrderResult {
  if (!dummySecret()) {
    throw new Error("RAZORPAY_DUMMY_SECRET must be set to use dummy mode in production");
  }
  const orderId = `order_dummy_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  const paymentId = `pay_dummy_${crypto.randomBytes(6).toString("hex")}`;
  return {
    orderId,
    amount,
    amountPaise: amount * 100,
    currency: "INR",
    platformFee,
    workerPayout,
    receipt: `KON-${bookingId}`,
    status: "created",
    razorpayKeyId: "rzp_test_dummy",
    mode: "dummy",
    testMode: true,
    dummyPayment: { paymentId, signature: signDummyPayment(orderId, paymentId) },
  };
}


// A signed checkout response alone does not tell us the capture state.
export async function hasCapturedPayment(paymentId: string, orderId: string, amountInr: number) {
  const paise = Math.round(amountInr * 100);
  if (!Number.isSafeInteger(paise) || paise <= 0 || !/^pay_[a-zA-Z0-9]+$/.test(paymentId)) return false;
  const auth = Buffer.from(RAZORPAY_KEY_ID + ":" + RAZORPAY_KEY_SECRET).toString("base64");
  const response = await fetch("https://api.razorpay.com/v1/payments/" + paymentId, {
    headers: { Authorization: "Basic " + auth },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Payment lookup unavailable");
  const payment = await response.json();
  return payment.id === paymentId && payment.order_id === orderId &&
    payment.status === "captured" && payment.captured === true &&
    payment.currency === "INR" && payment.amount === paise && payment.amount_refunded === 0;
}
