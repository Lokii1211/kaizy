"use client";
import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {useI18n} from "@/components/I18nProvider";
import { useRouter } from "next/navigation";
import { useTheme } from "@/stores/ThemeStore";
import { useAuth } from "@/stores/AuthStore";
import PullToRefresh from "@/components/PullToRefresh";
import LoadingShell from "@/components/LoadingShell";
import {bookingDate,bookingStatusLabel,matchesBooking} from "@/lib/booking-view";

// ============================================================
// HIRER DASHBOARD v12.0 — Urban Company + Swiggy hybrid
// Hero ETA → Services grid → Active jobs → History
// ============================================================

interface Booking {
  id: string; status: string; created_at: string;
  hirer_price: number; total_amount?: number; worker_id: string;
  trade?: string; worker_name?: string; has_review?: boolean; scheduled_for?: string; payment_status?: string;
  jobs: { trade: string; description: string } | null;
  worker_profiles: { users: { name: string } | null } | null;
}

const services = [
  { key: "electrician", icon: "⚡", label: "Electrician", color: "#FF6B00", popular: true },
  { key: "plumber", icon: "🔧", label: "Plumber", color: "#3B82F6", popular: true },
  { key: "mechanic", icon: "🚗", label: "Mechanic", color: "#8B5CF6", popular: false },
  { key: "ac_repair", icon: "❄️", label: "AC Repair", color: "#06B6D4", popular: true },
  { key: "carpenter", icon: "🪚", label: "Carpenter", color: "#F59E0B", popular: false },
  { key: "painter", icon: "🎨", label: "Painter", color: "#10B981", popular: false },
  { key: "mason", icon: "⚒️", label: "Mason", color: "#EF4444", popular: false },
  { key: "locksmith", icon: "🔑", label: "Locksmith", color: "#78716C", popular: false },
];

const tradeIcons: Record<string, string> = Object.fromEntries(services.map(s => [s.key, s.icon]));
const tradeColors: Record<string, string> = Object.fromEntries(services.map(s => [s.key, s.color]));

const statusConfig: Record<string, { label: string; color: string; pulse: boolean }> = {
  pending: { label: "Searching...", color: "var(--warning)", pulse: true },
  accepted: { label: "Accepted", color: "var(--brand)", pulse: false },
  en_route: { label: "En Route", color: "var(--info)", pulse: true },
  in_progress: { label: "In Progress", color: "var(--brand)", pulse: true },
  completed: { label: "Completed", color: "var(--success)", pulse: false },
  cancelled: { label: "Cancelled", color: "var(--danger)", pulse: false },
};

export default function HirerDashboard() {
  const {locale}=useI18n();
  const l=(en:string,ta:string)=>locale==="ta"?ta:en;
  const router = useRouter();
  const { isDark, toggle } = useTheme();
  const { user, userType, loading:authLoading } = useAuth();

  useEffect(() => {
    if (authLoading) return;
    if (!user) router.replace('/login');
    else if (userType === 'worker') router.replace('/dashboard/worker');
  }, [userType, user, authLoading, router]);

  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [onlineCount, setOnlineCount] = useState<number|null>(null);
  const [bookingsError,setBookingsError]=useState(false);
  const [hasLoaded,setHasLoaded]=useState(false);
  const [locationState,setLocationState]=useState<"loading"|"off"|"none"|"error"|"found">("loading");
  const [locationLabel, setLocationLabel] = useState("Detecting...");
  const [nearestEta, setNearestEta] = useState<number | null>(null);

  const userName = (user?.name || "").split(" ")[0] || "Hey!";

  const loadDashboardData = useCallback(async () => {
    const fetchBookings = async () => {
      try {
        const res = await fetch("/api/bookings?limit=100",{cache:"no-store"});
        const json = await res.json();
        if (!res.ok || !json.success || !Array.isArray(json.data))throw Error();
        setBookings(json.data);setBookingsError(false);setHasLoaded(true);
      } catch {setBookingsError(true);}
    };
    const fetchOnlineCount = fetch("/api/workers/toggle",{cache:"no-store"}).then(r => r.json()).then(j => {
      if (j.success) setOnlineCount(j.data.onlineCount);else setOnlineCount(null);
    }).catch(() => setOnlineCount(null));
    await Promise.all([fetchBookings(), fetchOnlineCount]);
  }, []);

  useEffect(() => {
    if(authLoading||!user||userType!=="hirer")return;
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition((pos) => {
        fetch(`/api/workers/nearby?limit=1&lat=${pos.coords.latitude.toFixed(2)}&lng=${pos.coords.longitude.toFixed(2)}`)
          .then(r => r.json())
          .then(j => {if(!j.success)throw Error(); const eta=j.data?.workers?.[0]?.eta;setNearestEta(typeof eta==="number"&&Number.isFinite(eta)?eta:null);setLocationState(typeof eta==="number"&&Number.isFinite(eta)?"found":"none");})
          .catch(() => {setNearestEta(null);setLocationState("error");});
        setLocationLabel("Your area");
      }, () => {setLocationLabel("Location off");setLocationState("off");}, {timeout:10000,maximumAge:60000});
    }else{setLocationLabel("Location off");setLocationState("off");}
    loadDashboardData().finally(() => setLoading(false));
  const timer=setInterval(()=>{if(!document.hidden&&navigator.onLine)loadDashboardData();},30000);
    return ()=>clearInterval(timer);
  }, [loadDashboardData,authLoading,user,userType]);

  const greeting = (() => {
    const h = Number(new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",hour:"2-digit",hourCycle:"h23"}).format(new Date()));
    return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  })();

  const activeBookings = bookings.filter(b => matchesBooking(b.status,"active"));
  const recentBookings = bookings.filter(b => matchesBooking(b.status,"completed")).slice(0, 3);

  if (authLoading || !user || userType !== 'hirer') return <LoadingShell />;

  return (
    <PullToRefresh onRefresh={loadDashboardData}>
      <div className="kaizy-workspace min-h-screen pb-28" style={{ background: "var(--bg-app)" }}>

        {/* ══════════════════════════════
            HEADER
        ══════════════════════════════ */}
        <div className="px-5 pt-6 pb-4">
          <div className="flex justify-between items-center gap-3 mb-0.5">
            <div className="min-w-0 break-words">
              <p className="text-[11px] font-semibold" style={{ color: "var(--text-3)" }}>{locale==="ta"?l("Welcome","வணக்கம்"):greeting}</p>
              <h1 className="text-[24px] font-black tracking-tight leading-tight"
                  style={{ color: "var(--text-1)", fontFamily: "'Epilogue', sans-serif" }}>
                {userName}
              </h1>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Link href="/notifications" aria-label="Notifications"
                    className="w-10 h-10 rounded-xl flex items-center justify-center relative active:scale-90 transition-transform"
                    style={{ background: "var(--bg-surface)" }}>
                <span className="text-[16px]">🔔</span>
                
              </Link>
              <button onClick={toggle} aria-label="Toggle theme"
                      className="w-10 h-10 rounded-xl flex items-center justify-center active:scale-90 transition-transform"
                      style={{ background: "var(--bg-surface)" }}>
                <span className="text-[16px]">{isDark ? "🌙" : "☀️"}</span>
              </button>
            </div>
          </div>

          {/* Location row */}
          <div className="flex items-center flex-wrap gap-1.5 mt-2">
            <span className="text-[11px]">📍</span>
            <span className="text-[11px] font-semibold" style={{ color: "var(--text-3)" }}>{locationLabel==="Detecting..."?l("Detecting location…","இருப்பிடம் தேடுகிறது…"):locationLabel==="Location off"?l("Location off","இருப்பிடம் முடக்கப்பட்டுள்ளது"):locationLabel==="Your area"?l("Your area","உங்கள் பகுதி"):locationLabel}</span>
            <span className="text-[11px]" style={{ color: "var(--text-3)" }}>·</span>
            <span className="text-[11px] font-bold" style={{ color: "var(--success)" }}>
              {loading?l("Loading…","ஏற்றுகிறது…"):onlineCount===null?l("Availability unavailable","கிடைக்கும் நிலை தெரியவில்லை"):l(`${onlineCount} workers online (all areas)`,`${onlineCount} பேர் ஆன்லைனில் (அனைத்து பகுதிகள்)`)}
            </span>
          </div>
        </div>

        {/* ══════════════════════════════
            HERO ETA CARD
        ══════════════════════════════ */}
        <div className="px-5 mb-5">
          <div
            className="kwork-hero rounded-[24px] p-5 overflow-hidden relative"
            style={{ background: "var(--gradient-cta)", boxShadow: "var(--shadow-brand)" }}
          >
            {/* Decorative circle */}
            <div className="absolute -right-8 -top-8 w-40 h-40 rounded-full" style={{ background: "rgba(255,255,255,0.07)" }} />
            <div className="absolute -right-2 top-8 w-24 h-24 rounded-full" style={{ background: "rgba(255,255,255,0.05)" }} />

            <div className="relative flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-[10px] font-bold text-white/60 uppercase tracking-widest mb-1">{l("Nearest worker · estimated arrival","அருகிலுள்ள பணியாளர் · மதிப்பிடப்பட்ட நேரம்")}</p>
                <div className="flex items-baseline gap-2">
                  <span className="text-[52px] font-black text-white leading-none"
                        style={{ fontFamily: "'JetBrains Mono', monospace" }}>
                    {nearestEta !== null ? nearestEta : "—"}
                  </span>
                  {nearestEta !== null && (
                    <span className="text-[18px] font-bold text-white/70 mb-1">min</span>
                  )}
                </div>
                <p className="text-[12px] font-medium text-white/65 mt-0.5">{locationState==="loading"?l("Checking nearby availability…","அருகிலுள்ள பணியாளர்களை தேடுகிறது…"):locationState==="off"?l("Enable location to check availability","இருப்பிடத்தை இயக்கவும்"):locationState==="none"?l("No available workers nearby","அருகில் பணியாளர் இல்லை"):locationState==="error"?l("Availability check failed","கிடைக்கும் நிலையை அறிய முடியவில்லை"):l("Estimated travel time","மதிப்பிடப்பட்ட பயண நேரம்")}</p>
              </div>

              <div className="flex flex-col items-end gap-2 mb-1">
                <Link href="/booking"
                      className="rounded-[14px] px-5 py-3 text-[12px] font-black active:scale-95 transition-transform"
                      style={{ background: "rgba(255,255,255,0.2)", color: "#fff", backdropFilter: "blur(8px)", border: "1px solid rgba(255,255,255,0.25)" }}>
                  {l("Book now →","இப்போது பதிவு →")}
                </Link>
                <Link href="/booking?mode=scheduled" className="kwork-secondary">{l("Schedule for later","பின்னர் முன்பதிவு")}</Link>
                <Link href="/emergency"
                      className="rounded-[12px] px-4 py-2 text-[10px] font-bold active:scale-95 transition-transform"
                      style={{ background: "rgba(255,255,255,0.1)", color: "rgba(255,255,255,0.85)" }}>
                  {l("SOS help","அவசர உதவி")}
                </Link>
              </div>
            </div>
          </div>
        </div>

        {/* ══════════════════════════════
            SERVICES GRID
        ══════════════════════════════ */}
        <div className="px-5 mb-5">
          <div className="flex items-center justify-between mb-3">
            <p className="text-[13px] font-black" style={{ color: "var(--text-1)", fontFamily: "'Epilogue', sans-serif" }}>
              {l("What do you need?","என்ன சேவை வேண்டும்?")}
            </p>
            <Link href="/search" className="text-[11px] font-bold" style={{ color: "var(--brand)" }}>
              {l("See all →","அனைத்தும் →")}
            </Link>
          </div>

          {/* 4-col grid */}
          <div className="kwork-services grid grid-cols-4 gap-2.5">
            {services.map(s => (
              <Link key={s.key} href={`/booking?trade=${s.key}`}
                    className="flex flex-col items-center gap-1.5 rounded-[18px] py-3 px-1 active:scale-95 transition-transform relative"
                    style={{ background: "var(--bg-card)", boxShadow: "var(--shadow-card)" }}>
                {s.popular && (
                  <div className="absolute -top-1 -right-1 w-4 h-4 rounded-full flex items-center justify-center"
                       style={{ background: "var(--brand)" }}>
                    <span className="text-[6px] font-black text-white">★</span>
                  </div>
                )}
                <div className="w-11 h-11 rounded-[14px] flex items-center justify-center text-[20px]"
                     style={{ background: "var(--kaizy-service-tint)" }}>
                  {s.icon}
                </div>
                <span className="text-[9px] font-bold text-center leading-tight"
                      style={{ color: "var(--text-2)" }}>
                  {locale==="ta"?({electrician:"எலக்ட்ரீஷியன்",plumber:"பிளம்பர்",mechanic:"மெக்கானிக்",ac_repair:"ஏசி பழுது",carpenter:"தச்சர்",painter:"பெயிண்டர்",mason:"கொத்தனார்",locksmith:"பூட்டு பழுது"} as Record<string,string>)[s.key]:s.label}
                </span>
              </Link>
            ))}
          </div>
        </div>

        {/* ══════════════════════════════
            ACTIVE BOOKINGS (if any)
        ══════════════════════════════ */}
        {activeBookings.length > 0 && (
          <div className="px-5 mb-5">
            <div className="flex items-center gap-2 mb-3">
              <div className="w-2 h-2 rounded-full online-dot" style={{ background: "var(--brand)" }} />
              <p className="text-[13px] font-black" style={{ color: "var(--text-1)", fontFamily: "'Epilogue', sans-serif" }}>
                {l("Active bookings","நடப்பில் உள்ள பதிவுகள்")}
              </p>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full ml-auto"
                    style={{ background: "var(--brand-tint)", color: "var(--brand)" }}>
                {activeBookings.length}
              </span>
            </div>

            <div className="space-y-2.5">
              {activeBookings.map(b => {
                const trade = b.jobs?.trade || b.trade || "service";
                const color = tradeColors[trade] || "#FF6B00";
                const icon = tradeIcons[trade] || "🔧";
                const sCfg = statusConfig[b.status] || {color:"var(--brand)",pulse:false};
                const workerName = b.worker_name || b.worker_profiles?.users?.name || (b.worker_id?l("Assigned worker","ஒதுக்கப்பட்ட பணியாளர்"):l("Finding worker…","பணியாளரை தேடுகிறது…"));
                return (
                  <Link key={b.id} href={`/tracking?bookingId=${b.id}`}
                        className="flex flex-wrap items-center gap-3.5 rounded-[20px] p-4 active:scale-[0.98] transition-transform"
                        style={{ background: "var(--bg-card)", boxShadow: "var(--shadow-card)" }}>
                    <div className="w-12 h-12 rounded-[16px] flex items-center justify-center text-[22px] shrink-0"
                         style={{ background: `${color}15` }}>{icon}</div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-bold truncate mb-0.5" style={{ color: "var(--text-1)" }}>
                        {b.jobs?.description || `${trade} job`}
                      </p>
                      <p className="text-[11px] font-medium" style={{ color: "var(--text-3)" }}>{workerName}</p>
                      {b.scheduled_for&&<p className="text-xs break-words" style={{color:"var(--text-2)"}}>{bookingDate(b.scheduled_for,locale==="ta")}</p>}
                    </div>
                    <div className="text-right shrink-0">
                      <div className="flex items-center gap-1 mb-1 justify-end">
                        <div className={`w-1.5 h-1.5 rounded-full ${sCfg.pulse ? "online-dot" : ""}`}
                             style={{ background: sCfg.color }} />
                        <span className="text-[9px] font-bold" style={{ color: sCfg.color }}>{bookingStatusLabel(b.status,locale==="ta")}</span>
                      </div>
                      <p className="text-[15px] font-black" style={{ color: "var(--text-1)", fontFamily: "'JetBrains Mono', monospace" }}>
                        {Number(b.total_amount)>0?"₹"+Number(b.total_amount).toLocaleString("en-IN"):"—"}
                      </p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        {/* ══════════════════════════════
            BOOKING HISTORY / EMPTY
        ══════════════════════════════ */}
        <div className="px-5 mb-5">
          <div className="flex items-center justify-between mb-3">
            <p className="text-[13px] font-black" style={{ color: "var(--text-1)", fontFamily: "'Epilogue', sans-serif" }}>
              {l("Recent bookings","சமீபத்திய பதிவுகள்")}
            </p>
            <Link href="/my-bookings" className="text-[11px] font-bold" style={{ color: "var(--brand)" }}>
              {l("See all →","அனைத்தும் →")}
            </Link>
          </div>

          {loading && [1, 2, 3].map(i => (
            <div key={i} className="skeleton rounded-[16px] mb-2" style={{ height: 72 }} />
          ))}

          {bookingsError&&<div role="alert" className="khistory-notice mb-3"><p>{hasLoaded?l("Could not refresh. Showing previous data.","புதுப்பிக்க முடியவில்லை. முந்தைய தகவல் காட்டப்படுகிறது."):l("Could not load your bookings.","பதிவுகளை ஏற்ற முடியவில்லை.")}</p><button className="underline font-bold" onClick={loadDashboardData}>{l("Retry","மீண்டும் முயலவும்")}</button></div>}
          {!loading && hasLoaded && !bookingsError && bookings.length === 0 && (
            <div className="rounded-[22px] p-7 text-center" style={{ background: "var(--bg-card)" }}>
              <span className="text-[44px] block mb-3">📋</span>
              <p className="text-[15px] font-black mb-1" style={{ color: "var(--text-1)" }}>{l("No bookings yet","இன்னும் பதிவுகள் இல்லை")}</p>
              <p className="text-[12px] font-medium mb-5" style={{ color: "var(--text-3)" }}>
                {l("Book your first service","உங்கள் முதல் சேவையை பதிவு செய்யவும்")}
              </p>
              <Link href="/booking"
                    className="inline-block rounded-[14px] px-8 py-3.5 text-[13px] font-black text-white active:scale-95 transition-transform"
                    style={{ background: "var(--gradient-cta)", boxShadow: "var(--shadow-brand)" }}>
                {l("Book a worker →","பணியாளரை பதிவு செய்யவும் →")}
              </Link>
            </div>
          )}

          {!loading && recentBookings.length > 0 && (
            <div className="space-y-2">
              {recentBookings.map(b => {
                const trade = b.jobs?.trade || b.trade || "electrician";
                const icon = tradeIcons[trade] || "🔧";
                const color = tradeColors[trade] || "#FF6B00";
                const workerName = b.worker_profiles?.users?.name || b.worker_name || l("Worker","பணியாளர்");
                return (
                  <div key={b.id} className="rounded-[16px] p-3.5"
                       style={{ background: "var(--bg-surface)" }}>
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-[12px] flex items-center justify-center text-[16px] shrink-0"
                           style={{ background: `${color}12` }}>{icon}</div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[12px] font-bold truncate" style={{ color: "var(--text-1)" }}>
                          {workerName} — {trade.replace('_', ' ')}
                        </p>
                        <p className="text-[10px] font-medium" style={{ color: "var(--text-3)" }}>
                          {new Date(b.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-[9px] font-bold px-2 py-0.5 rounded-full block mb-1"
                              style={{ background: "var(--success-tint)", color: "var(--success)" }}>{l("Done","முடிந்தது")} ✓</span>
                        <p className="text-[12px] font-black" style={{ color: "var(--text-1)", fontFamily: "'JetBrains Mono', monospace" }}>
                          ₹{b.hirer_price || b.total_amount || "—"}
                        </p>
                      </div>
                    </div>
                    <div className="flex gap-2 mt-2.5">
                      {!b.has_review && ["captured","released"].includes(b.payment_status||"") && (
                        <Link href={`/booking/review?bookingId=${b.id}`}
                              className="flex-1 text-center text-[9px] font-bold py-1.5 rounded-[10px]"
                              style={{ background: "var(--success-tint)", color: "var(--success)" }}>
                          {l("Rate","மதிப்பிடு")}
                        </Link>
                      )}
                      <Link href={`/booking?trade=${trade}&workerId=${b.worker_id}`}
                            className="flex-1 text-center text-[9px] font-bold py-1.5 rounded-[10px]"
                            style={{ background: "var(--brand-tint)", color: "var(--brand)" }}>
                        {l("Book again","மீண்டும் பதிவு")}
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ══════════════════════════════
            QUICK ACCESS
        ══════════════════════════════ */}
        <div className="px-5">
          <p className="text-[13px] font-black mb-3" style={{ color: "var(--text-1)", fontFamily: "'Epilogue', sans-serif" }}>
            {l("Quick access","விரைவு அணுகல்")}
          </p>
          <div className="grid grid-cols-3 gap-2.5">
            {[
              { icon: "💬", label: "AI Assistant", href: "/kaizybot", color: "#8B5CF6" },
              { icon: "💳", label: "KaizyPay", href: "/kaizypay", color: "#10B981" },
              { icon: "❓", label: "Help & FAQ", href: "/help", color: "#3B82F6" },
              { icon: "📋", label: "My Bookings", href: "/my-bookings", color: "#FF6B00" },
              { icon: "⚙️", label: "Settings", href: "/settings", color: "#78716C" },
              { icon: "🎁", label: "Rewards", href: "/rewards", color: "#F59E0B" },
            ].map(a => (
              <Link key={a.label} href={a.href}
                    className="flex flex-col items-center rounded-[18px] p-3.5 active:scale-95 transition-transform"
                    style={{ background: "var(--bg-card)" }}>
                <div className="w-10 h-10 rounded-[12px] flex items-center justify-center text-[18px] mb-2"
                     style={{ background: `${a.color}12` }}>
                  {a.icon}
                </div>
                <p className="text-[9px] font-bold text-center leading-tight" style={{ color: "var(--text-2)" }}>
                  {locale==="ta"?({"AI Assistant":"உதவியாளர்","KaizyPay":"கட்டணம்","Help & FAQ":"உதவி","My Bookings":"என் பதிவுகள்","Settings":"அமைப்புகள்","Rewards":"வெகுமதிகள்"} as Record<string,string>)[a.label]:a.label}
                </p>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </PullToRefresh>
  );
}
