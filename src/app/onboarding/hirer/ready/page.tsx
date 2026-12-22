"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "@/stores/ThemeStore";
import { useAuth } from "@/stores/AuthStore";
import UserAvatar from "@/components/UserAvatar";
import { formatPrice } from "@/lib/formatters";

// ============================================================
// HIRER ONBOARDING — SCREEN 3: READY
// Completion celebration · Real online workers live count & preview cards
// ============================================================

interface NearbyWorker {
  id: string;
  name: string;
  trade: string;
  rating: number;
  distance: number;
  rate: number;
  verified: boolean;
}

const tradeIcons: Record<string, string> = {
  electrician: "⚡",
  plumber: "🔧",
  mechanic: "🚗",
  ac_repair: "❄️",
  carpenter: "🪚",
  painter: "🎨",
  mason: "⚒️",
};

export default function HirerReadyOnboardingPage() {
  const router = useRouter();
  const { isDark } = useTheme();
  const { user, login } = useAuth();

  const [onlineCount, setOnlineCount] = useState<number | null>(null);
  const [workers, setWorkers] = useState<NearbyWorker[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const fetchOnlineWorkers = async () => {
      try {
        const saved = JSON.parse(localStorage.getItem("kaizy_saved_address") || "null");
        if (saved?.lat == null || saved?.lng == null) return;
        const params = new URLSearchParams({ lat: String(saved.lat), lng: String(saved.lng), radius: "15", limit: "3" });
        const res = await fetch("/api/workers/nearby?" + params);
        const json = await res.json();
        if (json.success && Array.isArray(json.data?.workers)) {
          setOnlineCount(json.data.total);
          setWorkers(json.data.workers.slice(0, 3));
        }
      } catch {
        setOnlineCount(null);
      }
    };

    fetchOnlineWorkers();
  }, []);

  const handleStartBooking = async () => {
    setLoading(true);
    try {
      // Mark onboarding as complete in Supabase users table
      await fetch("/api/auth/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onboarding_complete: true }),
      });

      if (user) {
        login({
          ...user,
          user_type: "hirer",
        });
      }

      router.push("/dashboard/hirer");
    } catch {
      router.push("/dashboard/hirer");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen flex flex-col justify-between px-6 pt-12 pb-8"
      style={{ background: isDark ? "var(--bg-app)" : "#FFFFFF" }}
    >
      <div>
        {/* ── Progress: Dot 3 of 3 (Complete) ── */}
        <div className="flex items-center justify-between mb-8">
          <div className="flex items-center gap-2">
            <div className="w-2.5 h-2.5 rounded-full" style={{ background: "var(--success)" }} />
            <div className="w-2.5 h-2.5 rounded-full" style={{ background: "var(--success)" }} />
            <div className="w-8 h-2.5 rounded-full" style={{ background: "var(--success)" }} />
          </div>
          <span
            className="text-[11px] font-bold"
            style={{ color: "var(--success)", fontFamily: "'JetBrains Mono', monospace" }}
          >
            COMPLETE ✓
          </span>
        </div>

        {/* ── Celebration Icon & Headline ── */}
        <div className="text-center mb-6 anim-spring">
          <div
            className="w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-4"
            style={{ background: "var(--success-tint)", border: "2px solid var(--success)" }}
          >
            <span className="text-[36px]">🎉</span>
          </div>
          <h1
            className="text-[28px] font-black tracking-tight"
            style={{ color: "var(--text-1)", fontFamily: "'Epilogue', sans-serif" }}
          >
            You&apos;re all set!
          </h1>
          <p className="text-[13px] font-semibold mt-1" style={{ color: "var(--text-3)" }}>
            Welcome to Kaizy&apos;s instant verified service network.
          </p>
        </div>

        {/* ── Live Workers Count Callout ── */}
        <div
          className="rounded-[20px] p-4 mb-5 flex items-center gap-3 shadow-sm"
          style={{ background: isDark ? "rgba(34,197,94,0.12)" : "rgba(34,197,94,0.08)", border: "1px solid rgba(34,197,94,0.2)" }}
        >
          <div className="w-3 h-3 rounded-full online-dot shrink-0" style={{ background: "var(--success)" }} />
          <p className="text-[12px] font-extrabold leading-snug" style={{ color: isDark ? "#4ADE80" : "#15803D" }}>
            {onlineCount === null ? "Check nearby availability when you start a booking." :
              `${onlineCount} nearby worker${onlineCount === 1 ? "" : "s"} online`}
          </p>
        </div>

        {/* ── Preview of 3 Nearest Workers (Non-interactive) ── */}
        <p className="text-[10px] font-black uppercase tracking-widest mb-3" style={{ color: "var(--text-3)" }}>
          {workers.length > 0 && "Nearby captains"}
        </p>

        <div className="space-y-2.5">
          {workers.map((w) => (
            <div
              key={w.id}
              className="rounded-[18px] p-3.5 flex items-center gap-3.5"
              style={{
                background: "var(--bg-card)",
                border: "1px solid var(--border-2)",
                boxShadow: "var(--shadow-sm)",
              }}
            >
              <UserAvatar
                name={w.name}
                size={44}
                badge={
                  w.verified ? (
                    <div className="text-[8px] rounded-full w-3.5 h-3.5 flex items-center justify-center" style={{ background: "var(--trust)", color: "#fff" }}>
                      ✓
                    </div>
                  ) : null
                }
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-[12px] font-bold truncate" style={{ color: "var(--text-1)" }}>
                    {w.name}
                  </p>
                  <span className="text-[8px] font-bold px-1.5 py-0.5 rounded-full" style={{ background: "var(--brand-tint)", color: "var(--brand)" }}>
                    {tradeIcons[w.trade] || "🔧"} {w.trade?.replace('_', ' ')}
                  </span>
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-[10px] font-bold" style={{ color: "var(--warning)" }}>
                    ★ {w.rating}
                  </span>
                  <span className="text-[9px] font-medium" style={{ color: "var(--text-3)" }}>
                    · {w.distance} km away
                  </span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[13px] font-black" style={{ color: "var(--text-1)", fontFamily: "'JetBrains Mono', monospace" }}>
                  {formatPrice(w.rate)}
                </p>
                <p className="text-[8px] font-semibold text-green-500">Available</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Start Booking Primary Button ── */}
      <div className="pt-6">
        <button
          type="button"
          onClick={handleStartBooking}
          disabled={loading}
          className="w-full rounded-[16px] py-4 text-[14px] font-black active:scale-[0.97] disabled:opacity-50 transition-all shadow-lg"
          style={{
            background: "var(--gradient-cta)",
            color: "#FFFFFF",
            boxShadow: "var(--shadow-brand)",
          }}
        >
          {loading ? "Launching App..." : "Start Booking →"}
        </button>
      </div>
    </div>
  );
}
