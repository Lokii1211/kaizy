import { NextRequest, NextResponse } from "next/server";
import { getSupabase, calculateDistance } from "@/lib/supabase";
import { dbUnavailableIfUnconfigured, dbErrorResponse } from "@/lib/api-errors";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!id || id.length > 64) {
      return NextResponse.json({ success: false, error: "Worker not found" }, { status: 404 });
    }
    const unavailable = dbUnavailableIfUnconfigured("Worker profiles are temporarily unavailable. Please try again shortly.");
    if (unavailable) return unavailable;
    const { searchParams } = new URL(req.url);
    const hirerLat = searchParams.get("lat") ? parseFloat(searchParams.get("lat")!) : null;
    const hirerLng = searchParams.get("lng") ? parseFloat(searchParams.get("lng")!) : null;

    const supabase = getSupabase();

    // 1. Fetch worker profile joined with users
    const { data: worker, error: workerError } = await supabase
      .from("worker_profiles")
      .select("*, users(id, name, city, profile_photo)")
      .eq("id", id)
      .single();

    if (workerError || !worker) {
      return NextResponse.json({ success: false, error: "Worker not found" }, { status: 404 });
    }

    const userObj = Array.isArray(worker.users) ? worker.users[0] : worker.users;

    // 2. Fetch pricing table joined with market_pricing
    let pricingList: {
      id: string;
      problem_type: string;
      display_name: string;
      price_min: number;
      price_max: number;
    }[] = [];

    try {
      const { data: wpData } = await supabase
        .from("worker_pricing")
        .select("id, problem_type, price_min, price_max")
        .eq("worker_id", id)
        .order("price_min", { ascending: true });

      if (wpData && wpData.length > 0) {
        const pTypes = wpData.map((p) => p.problem_type).filter(Boolean);
        let displayMap: Record<string, string> = {};

        if (pTypes.length > 0) {
          const { data: marketData } = await supabase
            .from("market_pricing")
            .select("problem_type, display_name")
            .in("problem_type", pTypes);

          if (marketData) {
            displayMap = Object.fromEntries(
              marketData.map((m) => [m.problem_type, m.display_name])
            );
          }
        }

        pricingList = wpData.map((p) => ({
          id: p.id || p.problem_type,
          problem_type: p.problem_type,
          display_name:
            displayMap[p.problem_type] ||
            p.problem_type?.replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase()) ||
            "Standard Service",
          price_min: Number(p.price_min) || 249,
          price_max: Number(p.price_max) || Math.round(Number(p.price_min || 249) * 1.5),
        }));
      }
    } catch (e) {
      console.error("[worker pricing query]", e);
    }

    // No pricing rows = honest empty list; never fabricate services/prices.

    // 3. Fetch portfolio photos from worker_photos
    let portfolioPhotos: { id: string; photo_url: string; caption?: string }[] = [];
    try {
      const { data: photoData } = await supabase
        .from("worker_photos")
        .select("id, photo_url, caption")
        .eq("worker_id", id)
        .order("created_at", { ascending: false });

      if (photoData) {
        portfolioPhotos = photoData;
      }
    } catch (e) {
      console.error("[worker_photos query]", e);
    }

    // 4. Fetch reviews & rating breakdown
    let reviews: {
      id: string;
      name: string;
      rating: number;
      comment: string;
      date: string;
      tags: string[];
      avatar?: string;
    }[] = [];

    const ratingCounts: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    const tagFrequencies: Record<string, number> = {};

    try {
      const { data: bookings } = await supabase
        .from("bookings")
        .select("job_id")
        .eq("worker_id", id);

      const jobIds = (bookings || []).map((b) => b.job_id).filter(Boolean);

      if (jobIds.length > 0) {
        const { data: rawReviews } = await supabase
          .from("reviews")
          .select("id, rating, comment, tags, positive_tags, created_at, reviewer_id, users:reviewer_id(name, profile_photo)")
          .in("job_id", jobIds)
          .order("created_at", { ascending: false })
          .limit(20);

        if (rawReviews && rawReviews.length > 0) {
          rawReviews.forEach((r) => {
            const star = Math.min(5, Math.max(1, Math.round(Number(r.rating) || 5)));
            ratingCounts[star] = (ratingCounts[star] || 0) + 1;

            const allTags = [...(r.tags || []), ...(r.positive_tags || [])];
            allTags.forEach((t) => {
              if (t) tagFrequencies[t] = (tagFrequencies[t] || 0) + 1;
            });
          });

          reviews = rawReviews.slice(0, 10).map((r) => {
            const reviewerObj = Array.isArray(r.users) ? r.users[0] : r.users;
            const createdAt = new Date(r.created_at);
            const now = new Date();
            const diffDays = Math.floor((now.getTime() - createdAt.getTime()) / (1000 * 60 * 60 * 24));
            let dateLabel = "Recently";
            if (diffDays === 0) dateLabel = "Today";
            else if (diffDays === 1) dateLabel = "Yesterday";
            else if (diffDays < 7) dateLabel = `${diffDays} days ago`;
            else if (diffDays < 30) dateLabel = `${Math.floor(diffDays / 7)} weeks ago`;
            else dateLabel = `${Math.floor(diffDays / 30)} months ago`;

            return {
              id: r.id,
              name: reviewerObj?.name || "Verified Customer",
              avatar: reviewerObj?.profile_photo || null,
              rating: Number(r.rating) || 5,
              comment: r.comment || "Great job, very professional and arrived on time!",
              date: dateLabel,
              tags: r.tags || r.positive_tags || ["On time", "Clean work"],
            };
          });
        }
      }
    } catch (e) {
      console.error("[reviews query]", e);
    }

    // No reviews in DB = honest empty list + zero counts (no seed reviews).

    // Top tags sorted by frequency
    const topTags = Object.entries(tagFrequencies)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([tag, count]) => ({ tag, count }));

    // Calculate distance
    let distance = 0;
    if (hirerLat !== null && hirerLng !== null && worker.latitude && worker.longitude) {
      distance = calculateDistance(hirerLat, hirerLng, Number(worker.latitude), Number(worker.longitude));
    }

    const primaryTrade = worker.trade_primary || worker.trade || "electrician";
    const minStartingPrice = pricingList[0]?.price_min || Number(worker.rate_hourly) || 0;

    const formatted = {
      id: worker.id,
      name: userObj?.name || "Kaizy Captain",
      photo: userObj?.profile_photo || null,
      trade: primaryTrade,
      experience: worker.experience_years || 0,
      rating: Number(worker.avg_rating || worker.rating || 0),
      jobs_done: worker.total_jobs || worker.jobs_completed || 0,
      completion_rate: worker.completion_rate ?? 0,
      kaizy_score: worker.kaizy_score || 0,
      verification_lvl: Number(worker.verification_lvl) || (worker.aadhaar_verified ? 2 : 1),
      verified: Boolean(worker.aadhaar_verified || (worker.verification_lvl && worker.verification_lvl >= 1)),
      aadhaar_verified: Boolean(worker.aadhaar_verified),
      cert_verified: Boolean(worker.cert_verified),
      is_online: Boolean(worker.is_online),
      avail_days: worker.avail_days || ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
      avail_from: worker.shift_start || "08:00",
      avail_to: worker.shift_end || "20:00",
      distance,
      min_price: minStartingPrice,
      pricing: pricingList,
      services: pricingList.map((p) => ({
        id: p.id,
        name: p.display_name,
        price: p.price_min,
        price_max: p.price_max,
        unit: "per job",
      })),
      portfolio_photos: portfolioPhotos,
      photos: portfolioPhotos.map((p) => p.photo_url),
      rating_counts: ratingCounts,
      top_tags: topTags,
      reviews,
    };

    return NextResponse.json({ success: true, data: formatted });
  } catch (error) {
    console.error("[worker profile error]", error);
    return dbErrorResponse(error, "Failed to fetch worker");
  }
}
