import { NextRequest, NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getUserFromRequest } from "@/lib/auth";
import { dbUnavailableIfUnconfigured, dbErrorResponse, serviceUnavailable } from "@/lib/api-errors";

// ═══════════════════════════════════════════════════════
// PUT /api/notifications/read-all — Mark all notifications as read
// ═══════════════════════════════════════════════════════

export async function PUT(req: NextRequest) {
  try {
    const jwt = await getUserFromRequest(req.cookies);
    const userId = jwt?.sub || null;

    if (!userId) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }

    const unavailable = dbUnavailableIfUnconfigured();
    if (unavailable) return unavailable;

    const supabase = getSupabase();
    const { error } = await supabase
      .from("notifications")
      .update({ is_read: true })
      .eq("user_id", userId)
      .eq("is_read", false);
    if (error) {
      console.error("[PUT /api/notifications/read-all db error]", error);
      return serviceUnavailable("Could not update notifications. Please try again.");
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[PUT /api/notifications/read-all error]", error);
    return dbErrorResponse(error, "Failed to mark all as read");
  }
}
