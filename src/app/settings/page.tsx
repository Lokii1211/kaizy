"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "@/stores/ThemeStore";
import { useAuth } from "@/stores/AuthStore";
import {useI18n} from "@/components/I18nProvider";
import UserAvatar from "@/components/UserAvatar";
import LoadingShell from "@/components/LoadingShell";
import { formatPrice } from "@/lib/formatters";

// ============================================================
// SETTINGS SCREEN — /settings
// Fully Functional: In-line Profile Edit · Verification Badges · Theme/Lang
// Notification Prefs · Worker Pricing & Availability · DPDP Account Deletion · Bug Reports
// ============================================================

const LANGUAGES = [{code:"ta",label:"தமிழ்"},{code:"en",label:"English"}] as const;

interface WorkerPricingRow {
  id: string;
  problem_type: string;
  display_name: string;
  price_min: number;
  price_max: number;
}

export default function SettingsPage() {
  const { isDark, preference:selectedTheme, setPreference } = useTheme();
  const {locale:selectedLang,setLocale}=useI18n();
  const l=(en:string,ta:string)=>selectedLang==="ta"?ta:en;
  const router = useRouter();
  const { user, userType: authUserType, logout,loading:authLoading,login } = useAuth();
  const [signingOut,setSigningOut]=useState(false);
  const [loadError,setLoadError]=useState(false);

  const [loading, setLoading] = useState(true);

  // Profile
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  // Verification Stats
  const [verificationLvl, setVerificationLvl] = useState(0);
  const [aadhaarVerified, setAadhaarVerified] = useState(false);
  const [certVerified, setCertVerified] = useState(false);

  // Appearance


  // Notifications
  const [notifPrefs, setNotifPrefs] = useState({
    push_job_alerts: true,
    push_bookings: true,
    push_payments: true,
    whatsapp_alerts: true,
    whatsapp_bookings: true,
  });

  // Worker Payment & UPI
  const [upiId, setUpiId] = useState("");
  const [showUpiModal, setShowUpiModal] = useState(false);
  const [newUpi, setNewUpi] = useState("");

  // Worker Pricing
  const [pricingList, setPricingList] = useState<WorkerPricingRow[]>([]);
  const [showPricingModal, setShowPricingModal] = useState(false);


  // Worker Availability
  const [availDays, setAvailDays] = useState<string[]>(["mon", "tue", "wed", "thu", "fri", "sat"]);
  const [availFrom, setAvailFrom] = useState("08:00");
  const [availTo, setAvailTo] = useState("20:00");
  const [nightAvailable, setNightAvailable] = useState(true);
  const [showAvailModal, setShowAvailModal] = useState(false);

  // Privacy & Deletion
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmationText, setDeleteConfirmationText] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [exportingData, setExportingData] = useState(false);

  // Support Bug Report
  const [showBugModal, setShowBugModal] = useState(false);
  const [bugCategory, setBugCategory] = useState("Map / Location");
  const [bugDescription, setBugDescription] = useState("");
  const [submittingBug, setSubmittingBug] = useState(false);

  // Toast
  const [toast, setToast] = useState<string | null>(null);



  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }, []);

  async function saveProfile(fields: Record<string, unknown>) {
    const response = await fetch("/api/auth/profile", {
      method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(fields),
    });
    if (!response.ok || !(await response.json()).success) throw Error("Profile update failed");
  }

  // ── 1. FETCH USER PROFILE & SETTINGS ──
  const fetchSettings = useCallback(async () => {
    setLoading(true);setLoadError(false);
    try {
      const me = await fetch("/api/auth/me", {cache:"no-store"});
      const userData = me.ok ? (await me.json()).data : null;

      if(!userData)throw Error();
      if (userData) {
        setName(userData.name || "User");
        setPhone(userData.phone || "");
        setPhotoUrl(userData.profile_photo || null);


        if (userData.notification_prefs) {
          setNotifPrefs((prev) => ({ ...prev, ...userData.notification_prefs }));
        }

        const wp = userData.worker_profile;
        if (wp) {
          setVerificationLvl(wp.verification_lvl ?? 0);
          setAadhaarVerified(Boolean(wp.aadhaar_verified));
          setCertVerified(Boolean(wp.cert_verified));
          setUpiId(wp.upi_id || "");
          if (wp.availability_days) setAvailDays(wp.availability_days);
          if (wp.available_from) setAvailFrom(wp.available_from);
          if (wp.available_to) setAvailTo(wp.available_to);
          setNightAvailable(Boolean(wp.night_available));
        }
      }

      if(userData.user_type==="worker"){
        const result=await fetch("/api/pricing/market?trade="+encodeURIComponent(userData.trade||"")).then(r=>r.json()).catch(()=>null);
        if(result?.success&&Array.isArray(result.data))setPricingList(result.data.slice(0,6).map((p:WorkerPricingRow)=>({...p,id:p.id||p.problem_type})));
      }
    } catch (err) {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(()=>{
    if(authLoading)return;
    if(!user){router.replace("/login");return;}
    fetchSettings();
  },[fetchSettings,authLoading,user?.id,router]);

  // ── SAVE PROFILE (NAME & PHOTO) ──
  const handleSaveProfile = async () => {
    setSavingProfile(true);
    try {
      await saveProfile({ name:name.trim() });
      if(user)login({...user,name:name.trim()});
      setIsEditingProfile(false);
      showToast("Profile updated successfully ✓");
    } catch {
      showToast("Failed to update profile");
    } finally {
      setSavingProfile(false);
    }
  };

  // ── CHANGE THEME ──
  const handleThemeChange=(theme:"dark"|"light"|"system")=>setPreference(theme);

  const handleLangChange=async(langCode:"en"|"ta")=>{
    setLocale(langCode);
    try{await saveProfile({language:langCode});}
    catch{showToast(langCode==="ta"?"இந்த சாதனத்தில் மட்டும் மொழி மாற்றப்பட்டது":"Language changed on this device only");}
  };

  const handleLogout=async()=>{
    if(signingOut)return;
    setSigningOut(true);
    try{
      const response=await fetch("/api/auth/logout",{method:"POST"});
      if(!response.ok||!(await response.json()).success)throw Error();
      logout();window.location.replace("/login");
    }catch{showToast(l("Could not sign out. Retry.","வெளியேற முடியவில்லை. மீண்டும் முயலவும்."));setSigningOut(false);}
  };

  // ── TOGGLE NOTIFICATION PREF ──
  const handleToggleNotif = async (key: keyof typeof notifPrefs) => {
    const updated = { ...notifPrefs, [key]: !notifPrefs[key] };
    setNotifPrefs(updated);
    try {
      await saveProfile({ notification_prefs: updated });
    } catch { setNotifPrefs(notifPrefs); showToast("Preferences could not be saved"); }
  };

  // ── UPDATE WORKER UPI ──
  const handleSaveUpi = async () => {
    if (!newUpi.includes("@")) {
      showToast("Please enter a valid UPI ID (e.g. name@bank)");
      return;
    }

    try {
      const res = await fetch("/api/auth/me", {method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({upi_id:newUpi})});
      if (!res.ok || !(await res.json()).success) throw Error();
    } catch { showToast("UPI ID could not be saved"); return; }
    setUpiId(newUpi);
    setShowUpiModal(false);
    showToast("UPI ID saved ✓");
  };

  // ── SAVE WORKER AVAILABILITY ──
  const handleSaveAvailability = async () => {
    try {
      await saveProfile({availability_days:availDays, available_from:availFrom, available_to:availTo, night_available:nightAvailable});
    } catch { showToast("Schedule could not be saved"); return; }
    setShowAvailModal(false);
    showToast("Availability schedule saved ✓");
  };

  // ── DPDP DATA EXPORT ──
  const handleExportData = async () => {
    setExportingData(true);
    try {
      const res = await fetch("/api/privacy/export", { method: "POST" });
      const json = await res.json();
      if (!res.ok||!json.success||!json.data)throw Error();
      if (json.success && json.data) {
        const blob = new Blob([JSON.stringify(json.data, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = json.filename || "kaizy-personal-data.json";
        a.click();
        URL.revokeObjectURL(url);
        showToast("Data exported under DPDP Act 2023 ✓");
      }
    } catch {
      showToast("Export failed. Try again.");
    } finally {
      setExportingData(false);
    }
  };

  // ── DPDP ACCOUNT DELETION ──
  const handleConfirmDelete = async () => {
    if (deleteConfirmationText !== "DELETE") {
      showToast("Please type DELETE to confirm");
      return;
    }

    setIsDeleting(true);
    try {
      const response=await fetch("/api/auth/delete-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm:"DELETE", reason: "User requested deletion from settings" }),
      });
      const result=await response.json();
      if(!response.ok || !result.success) {showToast(result.error||"Could not request deletion");return;}
      setShowDeleteModal(false);
      if (logout) logout();
      router.replace("/login");
    } catch {
      showToast("Could not request deletion");
    } finally {
      setIsDeleting(false);
    }
  };

  // ── SUBMIT BUG REPORT ──
  const handleSubmitBug = async () => {
    if (bugDescription.trim().length<10) {
      showToast("Describe the issue in at least 10 characters");
      return;
    }

    setSubmittingBug(true);
    try {
      const response=await fetch("/api/support/bug-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: bugCategory,
          description: bugDescription,
        }),
      });

      if(!response.ok||!(await response.json()).success)throw Error();
      setShowBugModal(false);
      setBugDescription("");
      showToast("Bug report submitted! Thank you for helping Kaizy.");
    } catch {
      showToast("Submission failed.");
    } finally {
      setSubmittingBug(false);
    }
  };

  if (loading||authLoading||!user) return <LoadingShell />;
  if(loadError)return <section className="kaizy-workspace p-4"><div className="khistory-notice" role="alert">{l("Could not load settings.","அமைப்புகளை ஏற்ற முடியவில்லை.")}<button className="khistory-primary" onClick={fetchSettings}>{l("Retry","மீண்டும் முயலவும்")}</button><button className="khistory-secondary" onClick={handleLogout} disabled={signingOut}>{l("Sign out","வெளியேறு")}</button></div></section>;

  const isWorker = authUserType === "worker" || Boolean(user?.user_type === "worker");

  return (
    <div
      className="kaizy-workspace min-h-screen pb-28"
      style={{ background: isDark ? "var(--bg-app)" : "#F9FAFB" }}
    >
      {/* ── TOAST MESSAGE ── */}
      {toast && (
        <div className="fixed top-4 left-4 right-4 z-50 p-3.5 rounded-[16px] bg-[#FF6B00] text-white text-[12px] font-black text-center shadow-2xl anim-up">
          {toast}
        </div>
      )}

      {/* ── HEADER ── */}
      <div
        className="px-5 pt-7 pb-4 border-b sticky top-0 z-30 backdrop-blur-md flex justify-between items-center"
        style={{
          background: isDark ? "rgba(10,10,10,0.92)" : "rgba(255,255,255,0.95)",
          borderColor: isDark ? "var(--border-2)" : "#E5E7EB",
        }}
      >
        <button
          type="button"
          onClick={() => router.back()}
          className="w-9 h-9 rounded-full flex items-center justify-center border font-bold"
          style={{ background: "var(--bg-card)", borderColor: "var(--border-2)" }}
        >
          ←
        </button>
        <h1
          className="text-[18px] font-black"
          style={{ color: "var(--text-1)", fontFamily: "'Epilogue', sans-serif" }}
        >
          {l("Settings & Profile","அமைப்புகள் மற்றும் கணக்கு")}
        </h1>
        <div className="w-9" />
      </div>

      <div className="px-5 pt-4 space-y-6 max-w-lg mx-auto">
        {/* ══════════════════════════════
            1. PROFILE SECTION
        ══════════════════════════════ */}
        <div
          className="p-5 rounded-[24px] border shadow-sm space-y-4"
          style={{ background: "var(--bg-card)", borderColor: "var(--border-2)" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative">
                <UserAvatar name={name} src={photoUrl} size={54} />
              </div>

              <div>
                {!isEditingProfile ? (
                  <>
                    <h2 className="text-[16px] font-black" style={{ color: "var(--text-1)" }}>
                      {name}
                    </h2>
                    <p className="text-[11px] font-mono text-gray-400">{phone}</p>
                  </>
                ) : (
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full min-w-0 p-2 rounded-[8px] text-[16px] font-bold border outline-none"
                    style={{ background: "var(--bg-surface)", color: "var(--text-1)" }}
                  />
                )}
              </div>
            </div>

            <button
              type="button"
              disabled={savingProfile}
              onClick={() => {
                if (isEditingProfile) handleSaveProfile();
                else setIsEditingProfile(true);
              }}
              className="px-3.5 py-1.5 rounded-full text-[11px] font-black bg-[#FF6B00] text-white active:scale-95 transition-all shadow-sm"
            >
              {savingProfile?l("Saving…","சேமிக்கிறது…"):isEditingProfile?l("Save","சேமி"):l("Edit","திருத்து")}
            </button>
          </div>

          {/* Verification Status List */}
          <div className="pt-3 border-t space-y-2" style={{ borderColor: "var(--border-2)" }}>
            <span className="text-[10px] font-black uppercase text-gray-400 tracking-wider block">
              {l("Verification Status","சரிபார்ப்பு நிலை")}
            </span>
            <div className="grid grid-cols-2 gap-2 text-[11px] font-bold">
              <span style={{color:"var(--text-2)"}}>{l("Phone verification pending","மொபைல் சரிபார்ப்பு நிலுவை")}</span>
              <span className={photoUrl ? "text-green-500" : "text-gray-400"}>
                {photoUrl ? "✓ Profile Photo" : "○ No Photo"}
              </span>
              <span className={aadhaarVerified ? "text-green-500" : "text-gray-400"}>
                {aadhaarVerified ? "✓ Government ID" : "○ ID Pending"}
              </span>
              <span className={certVerified ? "text-green-500" : "text-gray-400"}>
                {certVerified ? "✓ ITI / Trade Cert" : "○ Cert Pending"}
              </span>
            </div>

            {(!aadhaarVerified || !certVerified) && isWorker && (
              <Link
                href="/onboarding/worker/verification"
                className="block text-[11px] font-black text-[#FF6B00] pt-1 underline"
              >
                {l("Complete verification","சரிபார்ப்பை முடிக்கவும்")}
              </Link>
            )}
          </div>
        </div>

        {/* ══════════════════════════════
            2. APPEARANCE SECTION
        ══════════════════════════════ */}
        <div
          className="p-5 rounded-[24px] border shadow-sm space-y-4"
          style={{ background: "var(--bg-card)", borderColor: "var(--border-2)" }}
        >
          <span className="text-[11px] font-black uppercase text-gray-400 tracking-wider block">
            {l("Appearance & Language","தோற்றம் மற்றும் மொழி")}
          </span>

          {/* Theme 3-option radio */}
          <div>
            <span className="text-[12px] font-bold text-gray-400 block mb-2">{l("Theme Mode","தோற்ற முறை")}</span>
            <div className="flex gap-2">
              {(["dark", "light", "system"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={selectedTheme===t} onClick={() => handleThemeChange(t)}
                  className="flex-1 py-2.5 rounded-[12px] text-[12px] font-black border capitalize active:scale-95 transition-all"
                  style={{
                    background: selectedTheme === t ? "#FF6B00" : "var(--bg-surface)",
                    borderColor: selectedTheme === t ? "#FF6B00" : "var(--border-2)",
                    color: selectedTheme === t ? "#FFFFFF" : "var(--text-1)",
                  }}
                >
                  {t === "dark" ? "🌙 Dark" : t === "light" ? "☀️ Light" : "⚙️ System"}
                </button>
              ))}
            </div>
          </div>

          {/* Language chips */}
          <div className="pt-2 border-t" style={{ borderColor: "var(--border-2)" }}>
            <span className="text-[12px] font-bold text-gray-400 block mb-2">{l("App Language","செயலி மொழி")}</span>
            <div className="flex flex-wrap gap-1.5">
              {LANGUAGES.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  aria-pressed={selectedLang===l.code} onClick={() => handleLangChange(l.code)}
                  className="px-3 py-1.5 rounded-full text-[11px] font-black border transition-all active:scale-95"
                  style={{
                    background: selectedLang === l.code ? "#FF6B00" : "var(--bg-surface)",
                    borderColor: selectedLang === l.code ? "#FF6B00" : "var(--border-2)",
                    color: selectedLang === l.code ? "#FFFFFF" : "var(--text-1)",
                  }}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* ══════════════════════════════
            3. NOTIFICATIONS SECTION
        ══════════════════════════════ */}
        <div
          className="p-5 rounded-[24px] border shadow-sm space-y-3"
          style={{ background: "var(--bg-card)", borderColor: "var(--border-2)" }}
        >
          <span className="text-[11px] font-black uppercase text-gray-400 tracking-wider block">
            {l("Notification Preferences","அறிவிப்பு விருப்பங்கள்")}
          </span>

          <div className="divide-y divide-gray-100 dark:divide-gray-800 text-[13px]">
            <div className="py-2.5 flex justify-between items-center">
              <span className="font-bold" style={{ color: "var(--text-1)" }}>
                Push: Emergency Job Alerts
              </span>
              <input
                type="checkbox"
                aria-label="Emergency job alerts" checked={notifPrefs.push_job_alerts}
                onChange={() => handleToggleNotif("push_job_alerts")}
                className="w-5 h-5 accent-[#FF6B00]"
              />
            </div>

            <div className="py-2.5 flex justify-between items-center">
              <span className="font-bold" style={{ color: "var(--text-1)" }}>
                Push: Booking Updates
              </span>
              <input
                type="checkbox"
                aria-label="Booking updates" checked={notifPrefs.push_bookings}
                onChange={() => handleToggleNotif("push_bookings")}
                className="w-5 h-5 accent-[#FF6B00]"
              />
            </div>

            <div className="py-2.5 flex justify-between items-center">
              <span className="font-bold" style={{ color: "var(--text-1)" }}>
                WhatsApp: Job Alerts & Dispatch
              </span>
              <input
                type="checkbox"
                aria-label="WhatsApp alerts" checked={notifPrefs.whatsapp_alerts}
                onChange={() => handleToggleNotif("whatsapp_alerts")}
                className="w-5 h-5 accent-[#FF6B00]"
              />
            </div>

            <div className="py-2.5 flex justify-between items-center">
              <span className="font-bold" style={{ color: "var(--text-1)" }}>
                Payment & Escrow Notifications
              </span>
              <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-green-500/10 text-green-500">
                Always on
              </span>
            </div>
          </div>
        </div>

        {/* ══════════════════════════════
            4. WORKER-ONLY MANAGEMENT
        ══════════════════════════════ */}
        {isWorker && (
          <div
            className="p-5 rounded-[24px] border shadow-sm space-y-3"
            style={{ background: "var(--bg-card)", borderColor: "var(--border-2)" }}
          >
            <span className="text-[11px] font-black uppercase text-gray-400 tracking-wider block">
              {l("Captain Controls & Pricing","பணியாளர் அமைப்புகள் மற்றும் விலை")}
            </span>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setShowPricingModal(true)}
                className="w-full p-3 rounded-[16px] border flex justify-between items-center text-left active:scale-98"
                style={{ background: "var(--bg-surface)", borderColor: "var(--border-2)" }}
              >
                <div>
                  <span className="text-[13px] font-black" style={{ color: "var(--text-1)" }}>
                    ⚙️ Market pricing
                  </span>
                  <p className="text-[10px] text-gray-400">View typical labour prices</p>
                </div>
                <span className="text-gray-400 font-bold">→</span>
              </button>

              <button
                type="button"
                onClick={() => setShowAvailModal(true)}
                className="w-full p-3 rounded-[16px] border flex justify-between items-center text-left active:scale-98"
                style={{ background: "var(--bg-surface)", borderColor: "var(--border-2)" }}
              >
                <div>
                  <span className="text-[13px] font-black" style={{ color: "var(--text-1)" }}>
                    🕒 Working Hours & Days
                  </span>
                  <p className="text-[10px] text-gray-400">{availFrom} – {availTo} · {nightAvailable?l("Night availability on","இரவு வேலை உள்ளது"):l("Night availability off","இரவு வேலை இல்லை")}</p>
                </div>
                <span className="text-gray-400 font-bold">→</span>
              </button>

              <button
                type="button"
                onClick={() => setShowUpiModal(true)}
                className="w-full p-3 rounded-[16px] border flex justify-between items-center text-left active:scale-98"
                style={{ background: "var(--bg-surface)", borderColor: "var(--border-2)" }}
              >
                <div>
                  <span className="text-[13px] font-black" style={{ color: "var(--text-1)" }}>
                    💳 Payout UPI ID ({upiId})
                  </span>
                  <p className="text-[10px] text-gray-400">{l("Saved UPI details","சேமித்த UPI விவரங்கள்")}</p>
                </div>
                <span className="text-gray-400 font-bold">Change</span>
              </button>
            </div>
          </div>
        )}

        {/* ══════════════════════════════
            5. PRIVACY & DPDP ACT
        ══════════════════════════════ */}
        <div
          className="p-5 rounded-[24px] border shadow-sm space-y-3"
          style={{ background: "var(--bg-card)", borderColor: "var(--border-2)" }}
        >
          <span className="text-[11px] font-black uppercase text-gray-400 tracking-wider block">
            {l("Privacy & Data (DPDP Act 2023)","தனியுரிமை மற்றும் தரவு")}
          </span>

          <div className="space-y-2">
            <button
              type="button"
              onClick={handleExportData}
              disabled={exportingData}
              className="w-full py-3 rounded-[14px] text-[12px] font-black border flex items-center justify-center gap-2 active:scale-95"
              style={{
                background: "var(--bg-surface)",
                borderColor: "var(--border-2)",
                color: "var(--text-1)",
              }}
            >
              <span>📥</span>
              <span>{exportingData ? "Exporting JSON..." : "Download My Data (DPDP Export)"}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowDeleteModal(true)}
              className="w-full py-3 rounded-[14px] text-[12px] font-bold text-red-500 bg-red-500/10 border border-red-500/20 active:scale-95"
            >
              {l("Delete Account","கணக்கை நீக்கு")}
            </button>
          </div>
        </div>

        {/* ══════════════════════════════
            6. SUPPORT SECTION
        ══════════════════════════════ */}
        <div
          className="p-5 rounded-[24px] border shadow-sm space-y-3"
          style={{ background: "var(--bg-card)", borderColor: "var(--border-2)" }}
        >
          <span className="text-[11px] font-black uppercase text-gray-400 tracking-wider block">
            {l("Support & Help","ஆதரவு மற்றும் உதவி")}
          </span>

          <div className="grid grid-cols-2 gap-2 text-[12px] font-bold">
            <Link
              href="/help"
              className="p-3 rounded-[14px] border text-center active:scale-95"
              style={{ background: "var(--bg-surface)", borderColor: "var(--border-2)", color: "var(--text-1)" }}
            >
              {l("Help center","உதவி மையம்")}
            </Link>



            <button
              type="button"
              onClick={() => setShowBugModal(true)}
              className="p-3 rounded-[14px] border text-center active:scale-95"
              style={{ background: "var(--bg-surface)", borderColor: "var(--border-2)", color: "var(--text-1)" }}
            >
              {l("Report a bug","பிழையை தெரிவிக்கவும்")}
            </button>
          </div>
        </div>
        <button className="khistory-secondary w-full" disabled={signingOut} onClick={handleLogout}>{signingOut?l("Signing out…","வெளியேறுகிறது…"):l("Sign out","வெளியேறு")}</button>
      </div>

      {/* ══════════════════════════════
          DELETE ACCOUNT MODAL (DPDP)
      ══════════════════════════════ */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-5 anim-fade">
          <div
            className="w-full max-w-sm rounded-[24px] p-6 border shadow-2xl space-y-4 anim-spring"
            style={{
              background: isDark ? "var(--bg-card)" : "#FFFFFF",
              borderColor: isDark ? "var(--border-2)" : "#E5E7EB",
            }}
          >
            <span className="text-[36px] block text-center">⚠️</span>
            <h3 className="text-[17px] font-black text-center" style={{ color: "var(--text-1)" }}>
              Request account deletion?
            </h3>
            <p className="text-[12px] font-medium text-gray-400 text-center leading-relaxed">
              Your account will be deactivated immediately. Data removal requires a separate review.
            </p>

            <div className="space-y-1">
              <span className="text-[10px] font-bold text-gray-400 block">
                Type <strong>DELETE</strong> below to confirm:
              </span>
              <input
                type="text"
                value={deleteConfirmationText}
                onChange={(e) => setDeleteConfirmationText(e.target.value)}
                placeholder="DELETE"
                className="w-full p-3 rounded-[14px] border text-[13px] font-mono font-bold outline-none uppercase"
                style={{ background: "var(--bg-surface)", color: "var(--text-1)" }}
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                className="flex-1 py-3 rounded-[14px] text-[12px] font-bold border"
                style={{ background: "var(--bg-surface)", borderColor: "var(--border-2)" }}
              >
                Keep Account
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleteConfirmationText !== "DELETE" || isDeleting}
                className="flex-1 py-3 rounded-[14px] text-[12px] font-black bg-red-500 text-white disabled:opacity-40"
              >
                {isDeleting ? "Scheduling..." : "Submit request"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════
          REPORT BUG MODAL
      ══════════════════════════════ */}
      {showBugModal && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-5 anim-fade">
          <div
            className="w-full max-w-sm rounded-[24px] p-6 border shadow-2xl space-y-4"
            style={{
              background: isDark ? "var(--bg-card)" : "#FFFFFF",
              borderColor: isDark ? "var(--border-2)" : "#E5E7EB",
            }}
          >
            <div className="flex justify-between items-center">
              <h3 className="text-[16px] font-black" style={{ color: "var(--text-1)" }}>
                Report an Issue
              </h3>
              <button onClick={() => setShowBugModal(false)} className="text-gray-400 font-bold p-1">
                ✕
              </button>
            </div>

            <div className="space-y-3 text-[12px]">
              <div>
                <span className="text-gray-400 block mb-1">Issue Category:</span>
                <select
                  value={bugCategory}
                  onChange={(e) => setBugCategory(e.target.value)}
                  className="w-full p-2.5 rounded-[12px] border font-bold outline-none"
                  style={{ background: "var(--bg-surface)", color: "var(--text-1)" }}
                >
                  <option>Map / Location</option>
                  <option>Payment / Escrow</option>
                  <option>Dispatch / Job Alerts</option>
                  <option>Chat & Messages</option>
                  <option>Other</option>
                </select>
              </div>

              <div>
                <span className="text-gray-400 block mb-1">Describe what happened:</span>
                <textarea
                  value={bugDescription}
                  onChange={(e) => setBugDescription(e.target.value)}
                  placeholder="What went wrong? Steps to reproduce..."
                  rows={3}
                  className="w-full p-2.5 rounded-[12px] border font-medium outline-none resize-none"
                  style={{ background: "var(--bg-surface)", color: "var(--text-1)" }}
                />
              </div>

              <button
                type="button"
                onClick={handleSubmitBug}
                disabled={submittingBug}
                className="w-full py-3.5 rounded-[14px] text-[13px] font-black text-white active:scale-95 shadow-md"
                style={{ background: "#FF6B00" }}
              >
                {submittingBug ? "Submitting..." : "Submit Bug Report →"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════
          CHANGE UPI MODAL
      ══════════════════════════════ */}
      {showUpiModal && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-5 anim-fade">
          <div
            className="w-full max-w-sm rounded-[24px] p-6 border shadow-2xl space-y-4"
            style={{
              background: isDark ? "var(--bg-card)" : "#FFFFFF",
              borderColor: isDark ? "var(--border-2)" : "#E5E7EB",
            }}
          >
            <div className="flex justify-between items-center">
              <h3 className="text-[16px] font-black" style={{ color: "var(--text-1)" }}>
                Update Payout UPI ID
              </h3>
              <button onClick={() => setShowUpiModal(false)} className="text-gray-400 font-bold p-1">
                ✕
              </button>
            </div>

            <input
              type="text"
              value={newUpi}
              onChange={(e) => setNewUpi(e.target.value)}
              placeholder="e.g. raju@okhdfcbank"
              className="w-full p-3 rounded-[14px] border font-mono font-bold text-[13px] outline-none"
              style={{ background: "var(--bg-surface)", color: "var(--text-1)" }}
            />

            <button
              type="button"
              onClick={handleSaveUpi}
              className="w-full py-3.5 rounded-[14px] text-[13px] font-black text-white shadow-md"
              style={{ background: "#10B981" }}
            >
              Verify & Save UPI ✓
            </button>
          </div>
        </div>
      )}

      {/* ══════════════════════════════
          WORKER PRICING MODAL
      ══════════════════════════════ */}
      {showPricingModal && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-5 anim-fade">
          <div
            className="w-full max-w-sm rounded-[24px] p-6 border shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto"
            style={{
              background: isDark ? "var(--bg-card)" : "#FFFFFF",
              borderColor: isDark ? "var(--border-2)" : "#E5E7EB",
            }}
          >
            <div className="flex justify-between items-center">
              <h3 className="text-[16px] font-black" style={{ color: "var(--text-1)" }}>
                Market price ranges
              </h3>
              <button onClick={() => setShowPricingModal(false)} className="text-gray-400 font-bold p-1">
                ✕
              </button>
            </div>

            <div className="space-y-2.5">
              {pricingList.map((p) => (
                <div
                  key={p.id}
                  className="p-3 rounded-[14px] border flex justify-between items-center text-[12px]"
                  style={{ background: "var(--bg-surface)", borderColor: "var(--border-2)" }}
                >
                  <span className="font-bold" style={{ color: "var(--text-1)" }}>
                    {p.display_name}
                  </span>
                  <span className="font-black text-green-500 font-mono">
                    {formatPrice(p.price_min)} – {formatPrice(p.price_max)}
                  </span>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowPricingModal(false)}
              className="w-full py-3.5 rounded-[14px] text-[13px] font-black text-white shadow-md"
              style={{ background: "#10B981" }}
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* ══════════════════════════════
          WORKER AVAILABILITY MODAL
      ══════════════════════════════ */}
      {showAvailModal && (
        <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-5 anim-fade">
          <div
            className="w-full max-w-sm rounded-[24px] p-6 border shadow-2xl space-y-4"
            style={{
              background: isDark ? "var(--bg-card)" : "#FFFFFF",
              borderColor: isDark ? "var(--border-2)" : "#E5E7EB",
            }}
          >
            <div className="flex justify-between items-center">
              <h3 className="text-[16px] font-black" style={{ color: "var(--text-1)" }}>
                Working Hours & Days
              </h3>
              <button onClick={() => setShowAvailModal(false)} className="text-gray-400 font-bold p-1">
                ✕
              </button>
            </div>

            <div className="space-y-3 text-[12px]">
              <div>
                <span className="text-gray-400 block mb-1">Active Working Days:</span>
                <div className="flex gap-1.5 flex-wrap">
                  {["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((day) => {
                    const isSelected = availDays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() =>
                          setAvailDays((prev) =>
                            prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
                          )
                        }
                        className="px-2.5 py-1 rounded-full uppercase text-[10px] font-black border"
                        style={{
                          background: isSelected ? "#FF6B00" : "var(--bg-surface)",
                          borderColor: isSelected ? "#FF6B00" : "var(--border-2)",
                          color: isSelected ? "#FFFFFF" : "var(--text-1)",
                        }}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex gap-2">
                <div className="flex-1">
                  <span className="text-gray-400 block mb-1">From:</span>
                  <input
                    type="time"
                    value={availFrom}
                    onChange={(e) => setAvailFrom(e.target.value)}
                    className="w-full p-2 rounded-[10px] border font-mono font-bold"
                    style={{ background: "var(--bg-surface)", color: "var(--text-1)" }}
                  />
                </div>
                <div className="flex-1">
                  <span className="text-gray-400 block mb-1">To:</span>
                  <input
                    type="time"
                    value={availTo}
                    onChange={(e) => setAvailTo(e.target.value)}
                    className="w-full p-2 rounded-[10px] border font-mono font-bold"
                    style={{ background: "var(--bg-surface)", color: "var(--text-1)" }}
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={handleSaveAvailability}
                className="w-full py-3.5 rounded-[14px] text-[13px] font-black text-white shadow-md"
                style={{ background: "#10B981" }}
              >
                Save Availability Schedule ✓
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
