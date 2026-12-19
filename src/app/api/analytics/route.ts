import { NextRequest, NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getUserFromRequest } from "@/lib/auth";
import { dbUnavailableIfUnconfigured, dbErrorResponse } from "@/lib/api-errors";

// GET /api/analytics — Platform analytics (authenticated).
// Honest counts straight from the DB; sections we cannot compute yet
// are returned empty/null instead of invented demo numbers.
export async function GET(request: NextRequest) {
  try {
    const jwt = await getUserFromRequest(request.cookies);
    if (!jwt?.sub) {
      return NextResponse.json({ success: false, error: "Authentication required" }, { status: 401 });
    }
    const unavailable = dbUnavailableIfUnconfigured("Analytics are temporarily unavailable.");
    if (unavailable) return unavailable;

    const { searchParams } = new URL(request.url);
    const period = searchParams.get("period") || "monthly";
    const supabase = getSupabase();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const count = async (table: string, apply?: (q: any) => any) => {
      let q = supabase.from(table).select("id", { count: "exact", head: true });
      if (apply) q = apply(q);
      const { count: c, error } = await q;
      return error ? null : (c ?? 0);
    };

    const [totalWorkers, activeWorkers, totalHirers, totalBookings, completedBookings] =
      await Promise.all([
        count("worker_profiles"),
        count("worker_profiles", (q) => q.eq("is_online", true)),
        count("users", (q) => q.eq("user_type", "hirer")),
        count("bookings"),
        count("bookings", (q) => q.in("status", ["completed", "confirmed"])),
      ]);

    return NextResponse.json({
      success: true,
      period,
      data: {
        overview: {
          totalWorkers,
          activeWorkers,
          totalHirers,
          activeHirers: null,
          totalBookings,
          completedBookings,
          totalGmv: null,
          totalRevenue: null,
          avgRating: null,
        },
        growth: null,
        cityBreakdown: [],
        skillDemand: [],
        revenueBreakdown: null,
        funnel: null,
        kpi: null,
        weeklyTrend: [],
      },
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error("[analytics error]", error);
    return dbErrorResponse(error, "Failed to load analytics");
  }
}
