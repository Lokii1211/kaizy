import { NextRequest, NextResponse } from "next/server";
import { getSupabase } from "@/lib/supabase";
import { getUserFromRequest } from "@/lib/auth";

// ═══════════════════════════════════════════════════════
// POST /api/bot/chat — KonnectBot AI Engine with Claude
// Real User Context · Real Multilingual Persona · Elder Sibling Tone
// ═══════════════════════════════════════════════════════

export async function POST(req: NextRequest) {
  try {
    const jwt = await getUserFromRequest(req.cookies);
    const userId = jwt?.sub || null;

    const body = await req.json().catch(() => ({}));
    const { message, language = "en" } = body;

    if (!message || typeof message !== "string") {
      return NextResponse.json({ success: false, error: "Message is required" }, { status: 400 });
    }

    const supabase = getSupabase();

    // Anonymous callers get NO user context. Never fall back to another
    // user's profile/bookings/earnings.

    // 1. Fetch user context, recent bookings, and 30-day earnings in parallel
    const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000).toISOString();

    const [userRes, bookingsRes, earningsRes] = await Promise.all([
      userId
        ? supabase.from("users").select("name,user_type,worker_profiles(is_online,trade_primary,avg_rating,total_jobs,kaizy_score)").eq("id", userId).maybeSingle()
        : Promise.resolve({ data: null }),
      userId
        ? supabase
            .from("bookings")
            .select("status, total_amount, created_at, jobs(trade, problem_type)")
            .or(`hirer_id.eq.${userId},worker_id.eq.${userId}`)
            .order("created_at", { ascending: false })
            .limit(5)
        : Promise.resolve({ data: [] }),
      userId
        ? supabase
            .from("bookings")
            .select("net_to_worker")
            .eq("worker_id", userId)
            .eq("status", "confirmed")
            .gte("created_at", thirtyDaysAgo)
        : Promise.resolve({ data: [] }),
    ]);

    const user = userRes?.data;
    const recentBookings = bookingsRes?.data || [];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const earnings = (earningsRes?.data || []).reduce((s: number, b: any) => s + (Number(b.net_to_worker) || 0), 0);

    const langMap: Record<string, string> = {
      ta: "Tamil",
      hi: "Hindi",
      te: "Telugu",
      en: "English",
    };

    const targetLang = langMap[language] || "English";
    const workerProfile = Array.isArray(user?.worker_profiles)
      ? user.worker_profiles[0]
      : user?.worker_profiles;

    // 2. Build KonnectBot System Prompt
    const system = `You are KonnectBot — the intelligent AI assistant inside the Kaizy app.
Kaizy connects customers with verified skilled workers in India (Electricians, Plumbers, Mechanics, AC repair, Carpenters).
You speak like a helpful elder sibling (Anna / Bhaiyya / Chetan). Warm, direct, encouraging, practical, never robotic.

USER CONTEXT:
Name: ${user?.name || "Friend"}
Type: ${user?.user_type || "hirer"}
${
  user?.user_type === "worker"
    ? `Trade: ${workerProfile?.trade_primary || "Technician"}
KaizyScore: ${workerProfile?.kaizy_score ?? "unavailable"}/1000
Online now: ${Boolean(workerProfile?.is_online)}
Rating: ${workerProfile?.avg_rating ?? "unrated"}⭐
Confirmed job totals over 30 days (not payout status): ${userId && earningsRes.data ? Math.round(earnings) : "unavailable"}
Total jobs done: ${workerProfile?.total_jobs ?? 0}
Recent jobs count: ${recentBookings.length}`
    : `Recent bookings count: ${recentBookings.length}
Active booking: ${recentBookings[0] ? `${(recentBookings[0] as any)?.jobs?.trade || "service"} (${recentBookings[0].status})` : "None"}`
}

RULES:
1. LANGUAGE: Respond strictly in ${targetLang}.
2. LENGTH: Max 80 words per response. Be concise, actionable, and specific.
3. If asked about payments, refunds, or disputes: reassure them and direct them to support@kaizy.in or WhatsApp support.
4. If worker asks "how to get more jobs": give specific tips (maintain high KaizyScore, keep GPS online during peak hours 8-11am & 5-8pm, respond within 45s).
5. If hirer asks "where is my worker": explain tracking status and ETA.
6. Never share other users' private data or phone numbers without consent.`;

    let replyText = "";

    // 3. Invoke Anthropic Claude API if key present
    if (process.env.ANTHROPIC_API_KEY) {
      try {
        const Anthropic = (await import("@anthropic-ai/sdk")).default;
        const claude = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

        const response = await claude.messages.create({
          model: "claude-3-5-sonnet-20241022",
          max_tokens: 200,
          system,
          messages: [{ role: "user", content: message }],
        });

        const firstBlock = response.content[0];
        if (firstBlock && "text" in firstBlock) {
          replyText = firstBlock.text;
        }
      } catch (err) {
        console.warn("[Claude API call error]", err);
      }
    }

    // 4. Intelligent Context-Aware Local Fallback
    if (!replyText) {
      const lowerMsg = message.toLowerCase();

      if (lowerMsg.includes("job") || lowerMsg.includes("find")) {
        replyText = ({
          ta: "அருகிலுள்ள வேலைகளுக்கான அறிவிப்புகளைப் பெற டாஷ்போர்டில் ஆன்லைனில் இருங்கள்.",
          hi: "काम के अलर्ट के लिए डैशबोर्ड पर ऑनलाइन रहें।",
          te: "ఉద్యోగ అలర్ట్‌ల కోసం డ్యాష్‌బోర్డ్‌లో ఆన్‌లైన్‌లో ఉండండి.",
        } as Record<string, string>)[language] || "Go online on your dashboard to receive nearby job alerts.";
      } else if (/earning|money|payout|payment|escrow|work/.test(lowerMsg)) {
        replyText = language === "ta" ? "கட்டண நிலையை உங்கள் முன்பதிவு அல்லது வருமானப் பக்கத்தில் பார்க்கவும்." : "Check the booking or earnings page for payment status.";
      } else if (lowerMsg.includes("score")) {
        replyText = workerProfile?.kaizy_score != null ? `Your KaizyScore is ${workerProfile.kaizy_score}/1000.` : "Your score is unavailable.";
      } else if (lowerMsg.includes("active") || lowerMsg.includes("booking") || lowerMsg.includes("worker")) {
        const activeTrade = (recentBookings[0] as any)?.jobs?.trade || "service";
        replyText = recentBookings[0]
          ? `Your active booking for ${activeTrade} is currently in '${recentBookings[0].status}' status. You can track live GPS coordinates on your tracking screen.`
          : `You don't have an active booking right now. Tap 'Emergency SOS' or 'Browse Captains' to get started!`;
      } else {
        if (language === "ta") {
          replyText = `வணக்கம் ${user?.name || "நண்பா"}! நான் கொன்னெக்ட்பாட். முன்பதிவு, கட்டணம் அல்லது வேலை சம்பந்தமான எந்த உதவிக்கும் என்னிடம் கேட்கலாம்.`;
        } else if (language === "hi") {
          replyText = `नमस्ते ${user?.name || "भाई"}! मैं कोनेक्टबॉट हूँ। बुकिंग, पेमेंट या किसी भी काम में मदद चाहिए तो बेझिझक बताएं।`;
        } else {
          replyText = `Hello ${user?.name || "there"}! I'm KonnectBot. Whether you need fast emergency dispatch, payment clarification, or job assistance, I'm right here to guide you.`;
        }
      }
    }

    return NextResponse.json({
      success: true,
      reply: replyText,
      language: targetLang,
    });
  } catch (error) {
    console.error("[POST /api/bot/chat error]", error);
    return NextResponse.json(
      {
        success: true,
        reply: "Hello! I'm KonnectBot. How can I assist you with Kaizy bookings or services today?",
      },
      { status: 200 }
    );
  }
}
