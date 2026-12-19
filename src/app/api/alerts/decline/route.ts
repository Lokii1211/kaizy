import { NextRequest, NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getUserFromRequest } from "@/lib/auth";
import { dbUnavailableIfUnconfigured, dbErrorResponse, serviceUnavailable } from "@/lib/api-errors";

// ═══════════════════════════════════════════════════════
// PUT /api/alerts/decline — Worker declines a job alert
// ═══════════════════════════════════════════════════════

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { alertId, reason = "not_available" } = body;

    if (!alertId) {
      return NextResponse.json({ success: false, error: "alertId is required" }, { status: 400 });
    }

    const jwt = await getUserFromRequest(req.cookies);
    if (!jwt?.sub) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }
    const workerId = jwt.sub;
    const unavailable = dbUnavailableIfUnconfigured();
    if (unavailable) return unavailable;

    const supabase = getSupabase();
    const { data, error } = await supabase
      .from("job_alerts")
      .update({
        status: "declined",
        declined_reason: reason,
        updated_at: new Date().toISOString(),
      })
      .eq("id", alertId)
      .eq("worker_id", workerId)
      .select("id");

    if (error) {
      console.error("[PUT /api/alerts/decline db error]", error);
      return serviceUnavailable("Could not decline alert. Please try again.");
    }
    if (!data || data.length === 0) {
      return NextResponse.json({ success: false, error: "Alert not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, alertId, status: "declined" });
  } catch (error) {
    console.error("[PUT /api/alerts/decline error]", error);
    return dbErrorResponse(error, "Decline failed. Please try again.");
  }
}
