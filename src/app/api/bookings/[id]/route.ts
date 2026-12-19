import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { getUserFromRequest } from "@/lib/auth";
import { dbUnavailableIfUnconfigured, dbErrorResponse } from "@/lib/api-errors";

// ═══════════════════════════════════════════════════════
// GET /api/bookings/[id] — Fetch single booking detail
// Security: Verifies user is party to booking (Test 49: 403 on guessing UUID)
// ═══════════════════════════════════════════════════════

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const jwt = await getUserFromRequest(req.cookies);
    if (!jwt?.sub) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }
    const requestingUserId = jwt.sub;
    const unavailable = dbUnavailableIfUnconfigured("Booking details are temporarily unavailable. Please try again shortly.");
    if (unavailable) return unavailable;

    const { data: booking, error } = await supabaseAdmin
      .from("bookings")
      .select(`
        id, hirer_id, worker_id, status, created_at, completed_at,
        hirer_price, worker_payout, platform_fee,
        payment_status, otp, address,
        jobs(trade, description),
        worker_profiles!bookings_worker_id_fkey(
          id, avg_rating,
          users!worker_profiles_user_id_fkey(name, phone)
        )
      `)
      .eq("id", id)
      .single();

    if (error || !booking) {
      // Fallback: try simpler query
      const { data: simple } = await supabaseAdmin
        .from("bookings")
        .select("*")
        .eq("id", id)
        .single();

      if (!simple) {
        return NextResponse.json({ success: false, error: "Booking not found" }, { status: 404 });
      }

      // Authorization check — fail closed: caller must be a party.
      if (requestingUserId !== simple.hirer_id && requestingUserId !== simple.worker_id) {
        return NextResponse.json({ success: false, error: "Forbidden: Access denied to this booking" }, { status: 403 });
      }

      return NextResponse.json({
        success: true,
        data: {
          id: simple.id,
          status: simple.status || "pending",
          created_at: simple.created_at,
          completed_at: simple.completed_at,
          hirer_price: simple.hirer_price || simple.total_amount || 0,
          worker_payout: simple.worker_payout || 0,
          platform_fee: simple.platform_fee || 0,
          payment_status: simple.payment_status || "pending",
          // Start OTP is the hirer's secret — never expose it to the worker.
          otp: requestingUserId === simple.hirer_id ? simple.otp || "" : "",
          trade: simple.trade || "",
          description: simple.description || "",
          worker_name: "Worker",
          worker_phone: "",
          worker_rating: 0,
          worker_trade: simple.trade || "",
          worker_id: simple.worker_id || "",
          review_rating: null,
          review_tags: [],
          address: simple.address || "",
        },
      });
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const b = booking as any;

    // Authorization check — fail closed: caller must be a party.
    if (requestingUserId !== b.hirer_id && requestingUserId !== b.worker_id) {
      return NextResponse.json({ success: false, error: "Forbidden: Access denied to this booking" }, { status: 403 });
    }

    const workerProfile = b.worker_profiles;
    const job = b.jobs;

    // Fetch review if exists
    let reviewRating = null;
    let reviewTags: string[] = [];
    const { data: review } = await supabaseAdmin
      .from("reviews")
      .select("rating, tags")
      .eq("booking_id", id)
      .single();
    if (review) {
      reviewRating = review.rating;
      reviewTags = review.tags || [];
    }

    return NextResponse.json({
      success: true,
      data: {
        id: b.id,
        status: b.status || "pending",
        created_at: b.created_at,
        completed_at: b.completed_at,
        hirer_price: b.hirer_price || 0,
        worker_payout: b.worker_payout || 0,
        platform_fee: b.platform_fee || 0,
        payment_status: b.payment_status || "pending",
        otp: requestingUserId === b.hirer_id ? b.otp || "" : "",
        trade: job?.trade || "",
        description: job?.description || "",
        worker_name: workerProfile?.users?.name || "Worker",
        worker_phone: workerProfile?.users?.phone || "",
        worker_rating: workerProfile?.avg_rating || 0,
        worker_trade: job?.trade || "",
        worker_id: workerProfile?.id || "",
        review_rating: reviewRating,
        review_tags: reviewTags,
        address: b.address || "",
      },
    });
  } catch (error) {
    console.error("[booking detail error]", error);
    return dbErrorResponse(error, "Failed to fetch booking");
  }
}
