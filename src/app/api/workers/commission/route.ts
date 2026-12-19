import { NextResponse, NextRequest } from "next/server";
import { supabaseAdmin as supabase } from "@/lib/supabase";
import { getUserFromRequest } from "@/lib/auth";

// GET /api/workers/commission — Get worker's commission ledger
export async function GET(request: NextRequest) {
  try {
    const jwt = await getUserFromRequest(request.cookies);
    if (!jwt?.sub) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }
    const userId = jwt.sub;

    // Real data from Supabase
    const { data: commissions, error } = await supabase
      .from("commission_ledger")
      .select("*")
      .eq("worker_id", userId)
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      console.error("[commission fetch]", error);
      return NextResponse.json({ success: true, data: { pending_amount: 0, paid_amount: 0, total_jobs: 0, is_blocked: false, entries: [] } });
    }

    const entries = (commissions || []).map(c => ({
      id: c.id,
      job_id: c.job_id || `J-${c.id.slice(0, 4)}`,
      trade: c.trade || "electrician",
      date: new Date(c.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }),
      job_amount: c.job_amount || 0,
      commission: c.commission_amount || 0,
      status: c.paid ? "paid" : "pending",
    }));

    const pendingAmount = entries.filter(e => e.status === "pending").reduce((s, e) => s + e.commission, 0);
    const paidAmount = entries.filter(e => e.status === "paid").reduce((s, e) => s + e.commission, 0);

    return NextResponse.json({
      success: true,
      data: {
        pending_amount: pendingAmount,
        paid_amount: paidAmount,
        total_jobs: entries.length,
        is_blocked: pendingAmount >= 50,
        entries,
      },
    });
  } catch (error) {
    console.error("[commission]", error);
    return NextResponse.json({ success: false, error: "Server error" }, { status: 500 });
  }
}

// POST /api/workers/commission — Pay pending commission
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { action } = body;

    if (action === "pay") {
      const jwt = await getUserFromRequest(request.cookies);
      if (!jwt?.sub) {
        return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
      }
      // Fail closed: commission must not be marked paid without a
      // verified payment. Wire a Razorpay order + signature verify
      // (like /api/payments/verify) before enabling this.
      return NextResponse.json(
        { success: false, error: "Commission payment is not available yet" },
        { status: 501 }
      );
    }

    return NextResponse.json({ success: false, error: "Invalid action" }, { status: 400 });
  } catch (error) {
    console.error("[commission pay]", error);
    return NextResponse.json({ success: false, error: "Server error" }, { status: 500 });
  }
}
