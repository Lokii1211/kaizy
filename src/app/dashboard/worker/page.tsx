"use client";
import {subscribeToPush,unsubscribeFromPush,isPushSupported} from "@/lib/push";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import {useI18n} from "@/components/I18nProvider";
import { useRouter } from "next/navigation";
import { useTheme } from "@/stores/ThemeStore";
import { useAuth } from "@/stores/AuthStore";

import JobAlertOverlay, { JobAlert } from "@/components/JobAlertOverlay";
import NightSafetyBriefing from "@/components/NightSafetyBriefing";
import LoadingShell from "@/components/LoadingShell";
import { formatPrice } from "@/lib/formatters";

// ============================================================
// WORKER DASHBOARD — Fully Functional Realtime Workforce OS
// GPS Online Toggle · Real Bookings Earnings · Live Job Alerts · Real KaizyScore · Nearby Job Feed
// ============================================================

const tradeIcons: Record<string, string> = {
  electrician: "⚡",
  plumber: "🔧",
  mechanic: "🚗",
  ac_repair: "❄️",
  carpenter: "🪚",
  painter: "🎨",
  mason: "⚒️",
  locksmith: "🔒",
};

interface UserData {
  id: string;
  name: string;
  phone: string;
  user_type: string;
  trade?: string;
  trade_primary?: string;
  kaizy_score?: number;
  avg_rating?: number;
  total_jobs?: number;
  completion_rate?: number;
  verification_lvl?: number;
}

interface NearbyJob {
  id: string;
  trade: string;
  problem_type?: string;
  description?: string;
  address?: string;
  landmark?: string;
  estimated_price?: number;
  duration_min?: number;
  urgency?: string;
  created_at: string;
  distance_km?: number;
}

export default function WorkerDashboardPage() {
  const {locale}=useI18n();
  const l=(en:string,ta:string)=>locale==="ta"?ta:en;
  const { isDark, toggle } = useTheme();
  const { user: authUser, userType, loading:authLoading } = useAuth();
  const router = useRouter();

  // Role verification check
  useEffect(() => {
    if(authLoading)return;
    if(!authUser)router.replace("/login");
    else if (userType === "hirer") router.replace("/dashboard/hirer");
  }, [userType,authUser,authLoading,router]);


  const [user, setUser] = useState<UserData | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileError,setProfileError]=useState(false);
  const [profileRetry,setProfileRetry]=useState(0);
  const [earningsState,setEarningsState]=useState<"loading"|"ready"|"error">("loading");
  const [earningsRetry,setEarningsRetry]=useState(0);
  const [pushStatus,setPushStatus]=useState("");
  const [pushBusy,setPushBusy]=useState(false);
  const accepting=useRef(false);
  const [isOnline, setIsOnline] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [toastType, setToastType] = useState<"success" | "error">("success");

  // Earnings & Period state
  const [period, setPeriod] = useState<"today" | "week" | "month">("today");
  const [earnings, setEarnings] = useState(0);
  const [jobCount, setJobCount] = useState(0);

  // Profile & KaizyScore state
  const [kaizyScore, setKaizyScore] = useState(0);
  const [avgRating, setAvgRating] = useState(0);
  const [totalJobs, setTotalJobs] = useState(0);
  const [completionRate, setCompletionRate] = useState(0);
  const [verificationLvl, setVerificationLvl] = useState(0);
  const [streak, setStreak] = useState(0);

  // Real-time Job Alerts state
  const [activeJobAlert, setActiveJobAlert] = useState<JobAlert | null>(null);
  const [acceptedJob, setAcceptedJob] = useState<{ bookingId: string; otp: string; message: string; scheduled?:boolean } | null>(null);
  const [showNightBriefing, setShowNightBriefing] = useState(false);
  const [pendingAlertId, setPendingAlertId] = useState<string | null>(null);

  const dismissed=useRef<string|null>(null);
  const [alertNotice,setAlertNotice]=useState("Checking requests…");
  const currentUserId = user?.id || authUser?.id;

  const showToast = useCallback((msg: string, type: "success" | "error" = "success") => {
    setToastMsg(msg);
    setToastType(type);
    setTimeout(() => setToastMsg(null), 4000);
  }, []);

  // ── 1. FETCH LOGGED-IN USER & PROFILE ──
  useEffect(() => {
    if(authLoading||!authUser||userType!=="worker")return;
    const controller=new AbortController();
    setLoading(true);setProfileError(false);
    const fetchUserData = async () => {
      try {
        const res = await fetch("/api/auth/me",{signal:controller.signal,cache:"no-store"});
        const json = await res.json();

        if(controller.signal.aborted)return;
        if (!res.ok||!json.success||!json.data?.worker_profile)throw Error();
        if (json.success && json.data) {
          const u = json.data;
          setUser(u);

          const profile = u.worker_profile;
          if (profile) {
            setIsOnline(Boolean(profile.is_online));
            setKaizyScore(profile.kaizy_score || u.kaizy_score || 0);
            setAvgRating(Number(profile.avg_rating) || 0);
            setTotalJobs(Number(profile.total_jobs) || 0);
            setCompletionRate(Number(profile.completion_rate) || 0);
            setVerificationLvl(Number(profile.verification_lvl) || 0);
          }
        }
      } catch (err) {
        if(!controller.signal.aborted)setProfileError(true);
      } finally {
        if(!controller.signal.aborted)setLoading(false);
      }
    };

    fetchUserData();return ()=>controller.abort();
  }, [authLoading,authUser,userType,profileRetry]);

  // ── 2. REAL ONLINE TOGGLE WITH GPS ──
  const toggleOnline = async () => {
    if (!currentUserId) return;

    if (!isOnline) {
      // Going online: acquire live GPS coordinates
      setToggling(true);
      try {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
          if (!navigator.geolocation) {
            reject(new Error("Geolocation not supported"));
            return;
          }
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 10000,
          });
        });

        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;

        const response = await fetch("/api/workers/toggle", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            workerId: currentUserId,
            isOnline: true,
            latitude: lat,
            longitude: lng,
          }),
        });
        const result = await response.json();
        if (!response.ok || !result.success) {
          showToast(result.error || "Could not update availability", "error");
          return;
        }
        setIsOnline(true);
        if ("vibrate" in navigator) navigator.vibrate(50);
        showToast("You're online. Job alerts will appear here.", "success");
      } catch (err) {
        console.warn("[GPS error going online]", err);
        showToast("Enable location permission to go online", "error");
      } finally {
        setToggling(false);
      }
    } else {
      // Going offline
      setToggling(true);
      try {
        const response = await fetch("/api/workers/toggle", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            workerId: currentUserId,
            isOnline: false,
          }),
        });
        const result = await response.json();
        if (!response.ok || !result.success) {
          showToast(result.error || "Could not update availability", "error");
          return;
        }
        setIsOnline(false);
        showToast("You are now offline", "success");
      } catch (err) {
        console.error("[offline toggle error]", err);
        showToast("Could not go offline. Please retry.", "error");
      } finally {
        setToggling(false);
      }
    }
  };

  useEffect(()=>{
    if(!currentUserId||userType!=="worker")return;
    const controller=new AbortController();
    setEarningsState("loading");
    (async()=>{
      try{
        const res=await fetch("/api/earnings?period="+period,{signal:controller.signal,cache:"no-store"});
        const json=await res.json();
        if(!res.ok||!json.success)throw Error();
        if(controller.signal.aborted)return;
        setEarnings(Number(json.totalEarnings)||0);setJobCount(Number(json.totalJobs)||0);
        setStreak(Number(json.streak)||0);setEarningsState("ready");
      }catch{if(!controller.signal.aborted)setEarningsState("error");}
    })();
    return ()=>controller.abort();
  },[currentUserId,userType,period,earningsRetry]);

  // Show only requests assigned to this worker through the authenticated API.
  useEffect(()=>{
    if(!currentUserId || !isOnline){setActiveJobAlert(null);return;}
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>,running=false,failures=0;
    async function refresh(){
      if(controller.signal.aborted||running)return;
      clearTimeout(timer);
      if(!navigator.onLine){setAlertNotice("Offline. Waiting for connection…");return;}
      running=true;
      try {
        const response=await fetch("/api/workers/alerts",{signal:controller.signal,cache:"no-store"});
        const result=await response.json();
        if(controller.signal.aborted) return;
        if(!response.ok || !result.success) throw Error();
        failures=0;
        const next=result.data;
        const visible=next && next.secondsLeft>0 && next.id!==dismissed.current;
        setAlertNotice(result.locked?result.lockReason:visible?"New request received.":"Online and waiting for requests.");
        setActiveJobAlert(prev=>visible?(prev?.id===next.id?prev:next):null);
      } catch {
        failures++;
        if(!controller.signal.aborted) setAlertNotice("Could not check requests. Retrying automatically…");
      } finally {
        running=false;
        if(!controller.signal.aborted)timer=setTimeout(refresh,document.hidden?15000:Math.min(15000,2000*2**Math.min(failures,3)));
      }
    }
    const wake=()=>{if(!document.hidden)refresh();};
    const onPush=(event:MessageEvent)=>{if(event.data?.type==="KAIZY_PUSH")refresh();};
    refresh();
    document.addEventListener("visibilitychange",wake);
    window.addEventListener("online",wake);
    navigator.serviceWorker?.addEventListener("message",onPush);
    return ()=>{controller.abort();clearTimeout(timer);document.removeEventListener("visibilitychange",wake);window.removeEventListener("online",wake);navigator.serviceWorker?.removeEventListener("message",onPush);};
  },[currentUserId,isOnline]);


  // ── JOB ACCEPT / DECLINE HANDLERS ──
  const handleAcceptJob = useCallback(
    async (alertId: string) => {
      if (!currentUserId || !activeJobAlert || accepting.current) return;
      accepting.current=true;

      try {
        const res = await fetch("/api/jobs/accept", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ alertId }),
        });
        const json = await res.json();

        if (json.success && json.data?.bookingId) {
          const { bookingId } = json.data;
          dismissed.current=alertId;
          if ("vibrate" in navigator) navigator.vibrate([100, 50, 100]);

          try {
            sessionStorage.setItem(
              "kaizy_active_job",
              JSON.stringify({
                jobId: json.data.jobId,
                bookingId,
                trade: activeJobAlert.trade,
                problem: activeJobAlert.problem,
                pricing: { total: activeJobAlert.earnings },
              })
            );
          } catch {}

          setAcceptedJob({
            bookingId,
            otp:"",
            scheduled:!!activeJobAlert.scheduledFor,
            message: activeJobAlert.scheduledFor ? "Scheduled job accepted." : "Job accepted! Head to the customer.",
          });
          setActiveJobAlert(null);
          setTimeout(() => router.push(activeJobAlert.scheduledFor ? "/worker/my-jobs" : "/active-job"), 1500);
        } else {
          setAcceptedJob({
            bookingId: "",
            otp: "",
            message:
              json.error === "already_taken"
                ? "This job was just taken by another worker."
                : "Job expired. A new one will appear soon!",
          });
          setActiveJobAlert(null);
        }
      } catch {
        setAcceptedJob({
          bookingId: "",
          otp: "",
          message: "Failed to accept. Check your connection.",
        });
        setActiveJobAlert(null);
      } finally {accepting.current=false;}
    },
    [currentUserId, activeJobAlert, router]
  );

  const handleJobAlertAccept = useCallback(
    (alertId: string) => {
      const hour = Number(new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",hour:"2-digit",hourCycle:"h23"}).format(activeJobAlert?.scheduledFor?new Date(activeJobAlert.scheduledFor):new Date()));
      const isNightJob = hour >= 21 || hour < 6;

      if (isNightJob) {
        setPendingAlertId(alertId);
        setShowNightBriefing(true);
        return;
      }

      handleAcceptJob(alertId);
    },
    [handleAcceptJob,activeJobAlert?.scheduledFor]
  );

  const handleDeclineJob = useCallback((alertId: string) => {
    dismissed.current=alertId;
    setShowNightBriefing(false); setPendingAlertId(null);
    setActiveJobAlert(null);
    fetch("/api/workers/alerts",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({alertId})}).then(r=>{if(!r.ok)throw Error();}).catch(()=>setAlertNotice("Could not sync declined request."));
  }, []);

  const displayName = (user?.name || "").split(" ")[0] || "Captain";
  const primaryTrade = user?.trade_primary || user?.trade || "Electrician";
  const tierName =
    kaizyScore >= 800
      ? "KaizyPro"
      : kaizyScore >= 600
      ? "Elite"
      : kaizyScore >= 400
      ? "Trusted"
      : "Active";
  const tierColor =
    tierName === "KaizyPro"
      ? "#FF6B00"
      : tierName === "Elite"
      ? "#8B5CF6"
      : tierName === "Trusted"
      ? "#3B82F6"
      : "#22C55E";

  if (loading || authLoading || !authUser) {
    return <LoadingShell />;
  }

  if (userType !== "worker") return <LoadingShell />;
  if(profileError)return <section className="kaizy-workspace p-5"><div className="khistory-notice" role="alert"><p>{l("Unable to load worker profile. Check connection or finish registration.","பணியாளர் கணக்கை ஏற்ற முடியவில்லை. இணையத்தை சரிபார்க்கவும் அல்லது பதிவை முடிக்கவும்.")}</p><button onClick={()=>setProfileRetry(n=>n+1)} className="khistory-primary">{l("Retry","மீண்டும் முயலவும்")}</button><Link href="/register/worker" className="khistory-secondary">{l("Worker setup","பணியாளர் பதிவு")}</Link></div></section>;

  return (
    <div className="kaizy-workspace min-h-screen pb-28" style={{ background: "var(--bg-app)" }}>
      {/* ═══ TOAST BANNER NOTIFICATION ═══ */}
      {toastMsg && (
        <div
          className="fixed top-4 left-4 right-4 z-[9999] rounded-[18px] p-4 flex items-center gap-3 shadow-2xl anim-up"
          style={{
            background: toastType === "success" ? "#10B981" : "var(--danger)",
            color: "#FFFFFF",
          }}
        >
          <span className="text-[18px]">{toastType === "success" ? "✓" : "⚠️"}</span>
          <p className="text-[12px] font-black flex-1">{toastMsg}</p>
        </div>
      )}

      {/* ═══ REALTIME FULL-SCREEN JOB ALERT OVERLAY ═══ */}
      {activeJobAlert && (
        <JobAlertOverlay
          key={activeJobAlert.id} alert={activeJobAlert}
          onAccept={handleJobAlertAccept}
          onDecline={handleDeclineJob}
        />
      )}

      {/* ═══ NIGHT SAFETY BRIEFING ═══ */}
      {showNightBriefing && activeJobAlert && (
        <NightSafetyBriefing
          jobDetails={{
            trade: activeJobAlert.trade,
            distance: activeJobAlert.distance,
            earnings: activeJobAlert.earnings,
            area: activeJobAlert.address,
          }}
          onAccept={() => {
            setShowNightBriefing(false);
            if (pendingAlertId) handleAcceptJob(pendingAlertId);
            setPendingAlertId(null);
          }}
          onDecline={() => {
            setShowNightBriefing(false);
            setPendingAlertId(null);
            handleDeclineJob(activeJobAlert.id);
          }}
        />
      )}

      {/* ═══ ACCEPTED JOB MODAL BANNER ═══ */}
      {acceptedJob && (
        <div
          className="fixed top-0 left-0 right-0 z-[9998] p-5 animate-slide-down"
          style={{ background: acceptedJob.bookingId ? "#10B981" : "var(--warning)" }}
        >
          <div className="max-w-md mx-auto text-center">
            <p className="text-[18px] font-black text-white">
              {acceptedJob.bookingId ? "✅ Job Confirmed!" : "⚠️"}
            </p>
            <p className="text-[12px] mt-1 text-white/90 font-medium">{acceptedJob.message}</p>
            {acceptedJob.otp && (
              <p
                className="text-[26px] font-black text-white mt-2"
                style={{ letterSpacing: "6px", fontFamily: "'JetBrains Mono', monospace" }}
              >
                {acceptedJob.otp}
              </p>
            )}
            <button
              onClick={() => {
                setAcceptedJob(null);
                if (acceptedJob.bookingId) router.push(acceptedJob.scheduled?"/worker/my-jobs":"/active-job?bookingId="+encodeURIComponent(acceptedJob.bookingId));
              }}
              className="mt-3 text-[12px] font-black px-6 py-2 rounded-xl bg-white/20 text-white active:scale-95"
            >
              {acceptedJob.bookingId ? (acceptedJob.scheduled?l("View scheduled jobs","முன்பதிவு வேலைகள்"):l("View job","வேலை விவரம்")) : l("Dismiss","மூடு")}
            </button>
          </div>
        </div>
      )}

      {/* ══════════════════════════════
          TOP HEADER
      ══════════════════════════════ */}
      <div className="px-5 pt-6 pb-4">
        <div className="flex justify-between items-center mb-4">
          <div>
            <p className="text-[11px] font-bold" style={{ color: "var(--text-3)" }}>
              {l("Welcome back","வணக்கம்")}
            </p>
            <h1
              className="text-[24px] font-black tracking-tight leading-tight"
              style={{ color: "var(--text-1)", fontFamily: "'Epilogue', sans-serif" }}
            >
              {displayName}
            </h1>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              <span className="text-[11px] font-extrabold capitalize text-[#FF6B00]">
                {tradeIcons[primaryTrade.toLowerCase()] || "⚡"} {primaryTrade}
              </span>
              <span
                className="text-[9px] font-black px-2 py-0.5 rounded-full"
                style={{
                  background: `${tierColor}15`,
                  color: tierColor,
                  border: `1px solid ${tierColor}35`,
                }}
              >
                {tierName}
              </span>
              {streak >= 2 && (
                <span
                  className="text-[9px] font-black px-2 py-0.5 rounded-full"
                  style={{
                    background: "rgba(255,184,0,0.15)",
                    color: "#FFB800",
                    border: "1px solid rgba(255,184,0,0.3)",
                  }}
                >
                  🔥 {streak}d streak
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/notifications"
              aria-label="Notifications"
              className="w-10 h-10 rounded-xl flex items-center justify-center relative active:scale-90 transition-transform"
              style={{ background: "var(--bg-surface)" }}
            >
              <span className="text-[16px]">🔔</span>
            </Link>
            <button
              onClick={toggle}
              aria-label="Toggle theme"
              className="w-10 h-10 rounded-xl flex items-center justify-center active:scale-90 transition-transform"
              style={{ background: "var(--bg-surface)" }}
            >
              <span className="text-[16px]">{isDark ? "🌙" : "☀️"}</span>
            </button>
          </div>
        </div>

        {/* ══ 1. ONLINE TOGGLE BUTTON (Captures Live GPS) ══ */}
        <button
          onClick={toggleOnline}
          aria-pressed={isOnline}
          disabled={toggling}
          className="w-full rounded-[22px] p-5 active:scale-[0.98] transition-all shadow-xl"
          style={{
            background: isOnline
              ? "var(--gradient-cta)"
              : "var(--bg-card)",
            border: isOnline ? "none" : "1.5px solid var(--border-2)",
          }}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              {/* Slider Pill */}
              <div
                className="w-14 h-8 rounded-full relative transition-all flex-shrink-0"
                style={{ background: isOnline ? "rgba(255,255,255,0.25)" : "var(--bg-elevated)" }}
              >
                <div
                  className="absolute top-1 rounded-full w-6 h-6 transition-all"
                  style={{
                    background: isOnline ? "#fff" : "var(--text-3)",
                    left: isOnline ? 28 : 4,
                    boxShadow: "0 2px 8px rgba(0,0,0,0.2)",
                  }}
                />
              </div>

              <div className="text-left">
                <p
                  className="text-[16px] font-black leading-tight"
                  style={{
                    color: isOnline ? "#fff" : "var(--text-1)",
                    fontFamily: "'Epilogue', sans-serif",
                  }}
                >
                  {toggling
                    ? l("Updating GPS…","இருப்பிடம் புதுப்பிக்கிறது…")
                    : isOnline
                    ? l("You are online","ஆன்லைனில் உள்ளீர்கள்")
                    : l("You are offline","ஆஃப்லைனில் உள்ளீர்கள்")}
                </p>
                <p
                  className="text-[11px] font-medium mt-0.5"
                  style={{ color: isOnline ? "rgba(255,255,255,0.8)" : "var(--text-3)" }}
                >
                  {isOnline
                    ? l("Receiving nearby job requests","அருகிலுள்ள வேலை கோரிக்கைகள் வரும்")
                    : l("Go online to receive requests","கோரிக்கைகளைப் பெற ஆன்லைனில் செல்லவும்")}
                </p>
              </div>
            </div>

            {isOnline && (
              <div className="w-3.5 h-3.5 rounded-full online-dot bg-white shrink-0" />
            )}
          </div>
        </button>
      </div>

      {/* ══════════════════════════════
          2. REAL EARNINGS & PERIOD SELECTOR
      ══════════════════════════════ */}
      <div className="px-5 mb-5">
        <div
          className="rounded-[24px] p-5 shadow-lg relative overflow-hidden"
          style={{ background: "var(--bg-card)", border: "1px solid var(--border-2)" }}
        >
          {/* Period Selector Tabs */}
          <div className="flex items-center flex-wrap gap-2 justify-between mb-4">
            <p
              className="text-[10px] font-black uppercase tracking-widest"
              style={{ color: "var(--text-3)" }}
            >
              {l("Confirmed earnings","உறுதியான வருமானம்")}
            </p>
            <div className="flex rounded-full p-1 bg-black/5 dark:bg-white/5 border border-black/10 dark:border-white/10">
              {(["today", "week", "month"] as const).map((p) => (
                <button
                  key={p}
                  aria-pressed={period===p} onClick={() => setPeriod(p)}
                  className="px-3 py-1 rounded-full text-[10px] font-black uppercase transition-all capitalize"
                  style={{
                    background: period === p ? "var(--brand)" : "transparent",
                    color: period === p ? "#FFFFFF" : "var(--text-3)",
                  }}
                >
                  {p === "today" ? l("Today","இன்று") : p === "week" ? l("Week","வாரம்") : l("Month","மாதம்")}
                </button>
              ))}
            </div>
          </div>

          {/* Earnings Amount */}
          <div className="flex flex-wrap items-baseline gap-1 mb-4">
            <span
              className="text-[40px] font-black leading-none"
              style={{ color: "var(--success)", fontFamily: "'JetBrains Mono', monospace" }}
            >
              {earningsState==="ready"?"₹"+earnings.toLocaleString("en-IN"):"—"}
            </span>
            <span className="text-[12px] font-bold text-gray-400">
              {earningsState==="ready"?l(`${jobCount} paid jobs`,`${jobCount} கட்டண வேலைகள்`):earningsState==="loading"?l("Loading…","ஏற்றுகிறது…"):""}
            </span>
          </div>

          {earningsState==="error"&&<div className="khistory-notice mb-3" role="alert">{l("Earnings unavailable.","வருமான தகவல் கிடைக்கவில்லை.")}<button className="underline" onClick={()=>setEarningsRetry(n=>n+1)}>{l("Retry","மீண்டும் முயலவும்")}</button></div>}
          {/* 3. Real KaizyScore Stats Bar */}
          <div className="grid grid-cols-3 gap-3 pt-3 border-t border-gray-100 dark:border-gray-800">
            <div>
              <p
                className="text-[18px] font-black"
                style={{ color: "var(--brand)", fontFamily: "'JetBrains Mono', monospace" }}
              >
                {earningsState==="ready"?jobCount:"—"}
              </p>
              <p className="text-[9px] font-bold uppercase tracking-wide" style={{ color: "var(--text-3)" }}>
                {l("Period jobs","கால வேலைகள்")}
              </p>
            </div>
            <div>
              <p
                className="text-[18px] font-black text-amber-500"
                style={{ fontFamily: "'JetBrains Mono', monospace" }}
              >
                {avgRating>0?avgRating.toFixed(1)+" ★":"—"}
              </p>
              <p className="text-[9px] font-bold uppercase tracking-wide" style={{ color: "var(--text-3)" }}>
                {l("Rating","மதிப்பீடு")}
              </p>
            </div>
            <div>
              <p
                className="text-[18px] font-black text-blue-500"
                style={{ fontFamily: "'JetBrains Mono', monospace" }}
              >
                {kaizyScore}
              </p>
              <p className="text-[9px] font-bold uppercase tracking-wide" style={{ color: "var(--text-3)" }}>
                KaizyScore
              </p>
            </div>
          </div>
        </div>
      </div>

      <section className="mx-5 mb-6 p-5 rounded-2xl" style={{background:"var(--bg-card)"}} aria-live="polite">
        <h2 className="font-bold">{l("Job requests","வேலை கோரிக்கைகள்")}</h2>
        {isOnline && <div className="my-3">
          <div className="flex flex-wrap gap-2">
          <button disabled={pushBusy} className="rounded-xl py-3 px-4 font-bold text-white" style={{background:"var(--gradient-cta)"}} onClick={async()=>{
            setPushBusy(true);setPushStatus(l("Checking notifications…","அறிவிப்புகளைச் சரிபார்க்கிறது…"));
            try{
              if(!isPushSupported()){setPushStatus(l("Install Kaizy to your home screen on iPhone, or use a supported browser.","iPhone முகப்புத் திரையில் Kaizy நிறுவவும் அல்லது ஆதரிக்கும் உலாவியைப் பயன்படுத்தவும்."));return;}
              const ok=await subscribeToPush();
              setPushStatus(ok?l("Job notifications enabled on this device.","இந்தச் சாதனத்தில் வேலை அறிவிப்புகள் இயக்கப்பட்டன."):l("Push unavailable. Check notification permission or keep this page open.","அறிவிப்பு அனுமதியைச் சரிபார்க்கவும் அல்லது இந்தப் பக்கத்தைத் திறந்து வைக்கவும்."));
            }finally{setPushBusy(false);}
          }}>{l("Enable SOS & job notifications","SOS மற்றும் வேலை அறிவிப்புகளை இயக்கு")}</button>
          <button disabled={pushBusy} className="rounded-xl px-3 border text-sm" onClick={async()=>{setPushBusy(true);try{const ok=await unsubscribeFromPush();setPushStatus(ok?l("Notifications disabled.","அறிவிப்புகள் முடக்கப்பட்டன."):l("Could not disable. Try again.","முடக்க முடியவில்லை. மீண்டும் முயலவும்."));}finally{setPushBusy(false);}}}>{l("Disable","முடக்கு")}</button>
          </div>
          <p className="text-sm mt-2" role="status">{pushStatus}</p>
        </div>}
        <p className="text-sm mt-2">{isOnline ? alertNotice : "Go online to receive requests near your location."}</p>
      </section>

      {/* ══════════════════════════════
          QUICK SHORTCUTS
      ══════════════════════════════ */}
      <div className="px-5">
        <p
          className="text-[13px] font-black mb-3"
          style={{ color: "var(--text-1)", fontFamily: "'Epilogue', sans-serif" }}
        >
          {l("Worker tools","பணியாளர் கருவிகள்")}
        </p>
        <div className="grid grid-cols-3 gap-2.5">
          {[
            { icon: "💰", label: l("Earnings","வருமானம்"), href: "/earnings", color: "#10B981" },
            { icon: "📋", label: l("My jobs","என் வேலைகள்"), href: "/worker/my-jobs", color: "#FF6B00" },
            { icon: "🏆", label: l("Leaderboard","தரவரிசை"), href: "/leaderboard", color: "#F59E0B" },
            { icon: "🪪", label: "KaazyPass", href: "/verify", color: "#3B82F6" },
            { icon: "💬", label: "KaizyBot", href: "/kaizybot", color: "#8B5CF6" },
            { icon: "⚙️", label: l("Settings","அமைப்புகள்"), href: "/settings", color: "#78716C" },
          ].map((a) => (
            <Link
              key={a.label}
              href={a.href}
              className="flex flex-col items-center rounded-[18px] py-4 px-2 active:scale-[0.95] transition-all"
              style={{ background: "var(--bg-card)", boxShadow: "var(--shadow-card)" }}
            >
              <div
                className="w-11 h-11 rounded-[14px] flex items-center justify-center text-[20px] mb-2"
                style={{ background: `${a.color}12` }}
              >
                {a.icon}
              </div>
              <span className="text-[9px] font-bold text-center" style={{ color: "var(--text-2)" }}>
                {a.label}
              </span>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
