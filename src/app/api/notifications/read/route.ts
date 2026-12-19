import { NextRequest, NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getUserFromRequest } from "@/lib/auth";
import { dbUnavailableIfUnconfigured, dbErrorResponse, serviceUnavailable } from "@/lib/api-errors";

// ═══════════════════════════════════════════════════════
// PUT /api/notifications/read — Mark single notification as read
// ═══════════════════════════════════════════════════════

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { notificationId } = body;

    if (!notificationId) {
      return NextResponse.json({ success: false, error: "notificationId is required" }, { status: 400 });
    }

    const jwt = await getUserFromRequest(req.cookies);
    if (!jwt?.sub) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }
    const unavailable = dbUnavailableIfUnconfigured();
    if (unavailable) return unavailable;

    const supabase = getSupabase();
    const { data, error } = await supabase
      .from("notifications")
      .update({ is_read: true })
      .eq("id", notificationId)
      .eq("user_id", jwt.sub)
      .select("id");

    if (error) {
      console.error("[PUT /api/notifications/read db error]", error);
      return serviceUnavailable("Could not update notification. Please try again.");
    }
    if (!data || data.length === 0) {
      return NextResponse.json({ success: false, error: "Notification not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true, notificationId });
  } catch (error) {
    console.error("[PUT /api/notifications/read error]", error);
    return dbErrorResponse(error, "Failed to mark as read");
  }
}
