"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useTheme } from "@/stores/ThemeStore";

// ============================================================
// KAIZY LOGIN — Mobile or email + password
// Modes: login | signup (create password) | forgot (honest stub)
// ============================================================

type Mode = "login" | "signup" | "forgot";
type Role = "worker" | "hirer"; // internal 'hirer' = Customer (label only changed)

const WORKER_SKILLS = [
  { key: "electrician", icon: "⚡", name: "Electrician" },
  { key: "plumber", icon: "🔧", name: "Plumber" },
  { key: "mechanic", icon: "🚗", name: "Mechanic" },
  { key: "ac_repair", icon: "❄️", name: "AC Repair" },
  { key: "carpenter", icon: "🪚", name: "Carpenter" },
  { key: "mason", icon:"🧱", name:"Mason" },
  { key: "locksmith", icon:"🔑", name:"Locksmith" },
  { key: "painter", icon: "🎨", name: "Painter" },
];

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isDark } = useTheme();
  const roleParam = searchParams.get("role");
  const initialRole: Role = roleParam === "worker" ? "worker" : "hirer";
  const [mode, setMode] = useState<Mode>(searchParams.get("mode") === "signup" ? "signup" : "login");
  const [userType, setUserType] = useState<Role>(initialRole);
  const [city, setCity] = useState("");
  const [address, setAddress] = useState("");
  const [skills, setSkills] = useState<string[]>([]);
  const [serviceArea, setServiceArea] = useState("");
  const [experienceYears, setExperienceYears] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [useEmail,setUseEmail]=useState(false);
  const phoneLogin=mode==="login" && !useEmail;
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
  const phoneOk = /^[6-9]\d{9}$/.test(phone);
  const passwordOk = password.length >= 8 && /[A-Za-z]/.test(password) && /\d/.test(password);
  const canSubmit =
    mode === "login"
      ? (phoneLogin?phoneOk:emailOk) && password.length > 0
      : mode === "signup"
        ? name.trim().length > 0 && emailOk && phoneOk && passwordOk && password === confirm && (userType !== "worker" || skills.length > 0)
        : emailOk;

  const switchMode = (m: Mode) => {
    setMode(m);setUseEmail(false);setPassword("");setConfirm("");setShowPassword(false);
    setError("");
    setNotice("");
  };

  const submit = async () => {
    setError("");
    setNotice("");
    if (mode === "signup" && password !== confirm) {
      setError("Passwords do not match");
      return;
    }
    setLoading(true);
    try {
      const endpoint =
        mode === "login"
          ? "/api/auth/login"
          : mode === "signup"
            ? "/api/auth/signup"
            : "/api/auth/forgot-password";
      const payload =
        mode === "login"
          ? (phoneLogin ? {phone,password} : { email: email.trim(), password })
          : mode === "signup"
            ? {
                name: name.trim(), email: email.trim(), phone, password, userType,
                ...(userType === "hirer"
                  ? { city: city.trim(), address: address.trim() }
                  : { skills, serviceArea: serviceArea.trim(), experienceYears: parseInt(experienceYears) || 0 }),
              }
            : { email: email.trim() };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        const redirect = searchParams.get("redirect");
        const dest =
          redirect && /^\/(?![\\/])/.test(redirect) && new URL(redirect,window.location.origin).origin===window.location.origin
            ? redirect
            : mode === "signup" && data.userType === "worker"
              ? "/register/worker"
              : data.userType === "worker"
                ? "/dashboard/worker"
                : "/dashboard/hirer";
        window.location.replace(dest);
      } else {
        setError(data.error || "Something went wrong. Please try again.");
      }
    } catch {
      setError("Network error. Check your connection.");
    } finally {
      setLoading(false);
    }
  };

  const inputStyle: React.CSSProperties = {
    background: isDark ? "var(--bg-lowest)" : "#F8F8F8",
    border: "1.5px solid var(--border-2)",
    color: isDark ? "var(--text-1)" : "#111",
  };
  const labelCls = "text-[10px] font-black uppercase tracking-widest mb-2 block";

  return (
    <div className="min-h-screen flex flex-col" style={{ background: isDark ? "var(--bg-lowest)" : "#FFFFFF" }}>
      <div
        className="relative flex-shrink-0 overflow-hidden flex flex-col items-center justify-center px-6 pt-10 pb-8"
        style={{ minHeight: "32vh", background: "linear-gradient(160deg, #092e25, #18664c)" }}
      >
        <div className="absolute -top-16 -right-16 w-56 h-56 rounded-full" style={{ background: "rgba(255,255,255,0.08)" }} />
        <div className="absolute -bottom-12 -left-12 w-44 h-44 rounded-full" style={{ background: "rgba(255,255,255,0.06)" }} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/kaizy-logo.png" alt="Kaizy" className="w-16 h-16 rounded-[18px] mb-3 shadow-xl relative z-10" />
        <h1 className="text-[26px] font-black text-white leading-tight tracking-tight text-center relative z-10" style={{ fontFamily: "'Epilogue', sans-serif" }}>
          {mode === "forgot"
            ? "Forgot password"
            : mode==="login" ? "Log in to Kaizy" : userType === "worker"
              ? mode === "signup" ? "Join Kaizy as a Worker" : "Worker log in"
              : mode === "signup" ? "Create Customer account" : "Customer log in"}
        </h1>
        <p className="text-[12px] font-semibold mt-1 text-white/80 text-center relative z-10">
          {mode==="login"?"One login for customers and workers":userType === "worker" ? "Get jobs near you · Earn with Kaizy" : "Find workers near you"}
        </p>
        <div className="flex items-center justify-center gap-2 mt-4 relative z-10 flex-wrap">
          {["⚡ Nearby jobs", "📍 Tamil Nadu", "🔐 Password login"].map(t => (
            <span key={t} className="text-[9px] font-bold px-3 py-1 rounded-full text-white" style={{ background: "rgba(255,255,255,0.18)" }}>
              {t}
            </span>
          ))}
        </div>
      </div>

      <div
        className="flex-1 flex flex-col rounded-t-[28px] px-6 pt-6 pb-8 -mt-5 relative z-10"
        style={{ background: isDark ? "var(--bg-app)" : "#FFFFFF", boxShadow: "0 -4px 24px rgba(0,0,0,0.08)" }}
      >
        {mode !== "forgot" && (
          <div className="grid grid-cols-2 gap-2 mb-5 rounded-[16px] p-1" style={{ background: "var(--bg-surface)" }}>
            {(["login", "signup"] as Mode[]).map(m => (
              <button
                key={m}
                type="button"
                onClick={() => switchMode(m)}
                className="rounded-[12px] py-2.5 text-[12px] font-black active:scale-[0.98] transition-all"
                style={{
                  background: mode === m ? "var(--brand)" : "transparent",
                  color: mode === m ? "#FFFFFF" : "var(--text-3)",
                }}
              >
                {m === "login" ? "Log in" : "Sign up"}
              </button>
            ))}
          </div>
        )}

        {mode === "signup" && (
          <>
            <p className={labelCls} style={{ color: "var(--text-3)" }}>I am registering as</p>
            <div className="grid grid-cols-2 gap-3 mb-5">
              {([
                { key: "hirer" as const, icon: "🏠", title: "Customer", sub: "Book a worker" },
                { key: "worker" as const, icon: "👷", title: "Worker", sub: "Find jobs near me" },
              ]).map(r => (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => setUserType(r.key)}
                  className="flex flex-col rounded-[20px] p-4 text-left active:scale-[0.97] transition-all"
                  style={{
                    background: userType === r.key ? (isDark ? "rgba(255,107,0,0.12)" : "rgba(255,107,0,0.06)") : "var(--bg-surface)",
                    border: `2px solid ${userType === r.key ? "var(--brand)" : "transparent"}`,
                  }}
                >
                  <span className="text-[28px] mb-1.5">{r.icon}</span>
                  <span className="text-[13px] font-extrabold" style={{ color: "var(--text-1)" }}>{r.title}</span>
                  <span className="text-[10px] font-medium" style={{ color: "var(--text-3)" }}>{r.sub}</span>
                </button>
              ))}
            </div>
          </>
        )}

        {mode === "signup" && (
          <>
            <label className={labelCls} style={{ color: "var(--text-3)" }}>Full name</label>
            <input
              type="text"
              value={name}
              onChange={e => { setName(e.target.value); setError(""); }}
              className="w-full rounded-[18px] py-[15px] px-4 text-[15px] font-bold outline-none mb-4"
              style={inputStyle}
              placeholder="Your name"
              autoComplete="name"
            />

            <label className={labelCls} style={{ color: "var(--text-3)" }}>Mobile Number</label>
            <div className="flex items-center rounded-[18px] overflow-hidden mb-4" style={inputStyle}>
              <span className="px-4 text-[14px] font-bold shrink-0" style={{ color: "var(--text-2)" }}>🇮🇳 +91</span>
              <input
                type="tel"
                value={phone}
                onChange={e => { setPhone(e.target.value.replace(/\D/g,"").replace(/^(?:91|0)(?=[6-9]\d{9}$)/,"")); setError(""); }}
                className="min-w-0 flex-1 py-[15px] px-2 text-[16px] font-bold tracking-[0.08em] outline-none bg-transparent"
                style={{ color: inputStyle.color, fontFamily: "'JetBrains Mono', monospace" }}
                placeholder="98765 43210"
                inputMode="numeric"
                autoComplete="tel"
              />
              {phoneOk && <span className="pr-4 text-green-500 font-bold">✓</span>}
            </div>

            {userType === "hirer" ? (
              <>
                <label className={labelCls} style={{ color: "var(--text-3)" }}>City (optional)</label>
                <input type="text" value={city} onChange={e => setCity(e.target.value)}
                  className="w-full rounded-[18px] py-[15px] px-4 text-[15px] font-bold outline-none mb-4"
                  style={inputStyle} placeholder="e.g. Coimbatore" autoComplete="address-level2" />
                <label className={labelCls} style={{ color: "var(--text-3)" }}>Home address (optional)</label>
                <input type="text" value={address} onChange={e => setAddress(e.target.value)}
                  className="w-full rounded-[18px] py-[15px] px-4 text-[15px] font-bold outline-none mb-4"
                  style={inputStyle} placeholder="House / street / area" autoComplete="street-address" />
              </>
            ) : (
              <>
                <label className={labelCls} style={{ color: "var(--text-3)" }}>Your skills (pick at least one)</label>
                <div className="grid grid-cols-3 gap-2 mb-4">
                  {WORKER_SKILLS.map(s => (
                    <button key={s.key} type="button"
                      onClick={() => setSkills(prev => prev.includes(s.key) ? prev.filter(k => k !== s.key) : [...prev, s.key])}
                      className="rounded-[14px] py-2.5 text-[11px] font-extrabold active:scale-[0.97] transition-all"
                      style={{
                        background: skills.includes(s.key) ? "rgba(255,107,0,0.12)" : "var(--bg-surface)",
                        border: `2px solid ${skills.includes(s.key) ? "var(--brand)" : "transparent"}`,
                        color: "var(--text-1)",
                      }}>
                      {s.icon} {s.name}
                    </button>
                  ))}
                </div>
                <label className={labelCls} style={{ color: "var(--text-3)" }}>Service area / city</label>
                <input type="text" value={serviceArea} onChange={e => { setServiceArea(e.target.value); setError(""); }}
                  className="w-full rounded-[18px] py-[15px] px-4 text-[15px] font-bold outline-none mb-4"
                  style={inputStyle} placeholder="e.g. Kovaipudur, Coimbatore" />
                <label className={labelCls} style={{ color: "var(--text-3)" }}>Experience (years)</label>
                <input type="text" inputMode="numeric" value={experienceYears}
                  onChange={e => setExperienceYears(e.target.value.replace(/\D/g, "").slice(0, 2))}
                  className="w-full rounded-[18px] py-[15px] px-4 text-[15px] font-bold outline-none mb-2"
                  style={inputStyle} placeholder="e.g. 5" />
                <p className="text-[10px] font-medium mb-4" style={{ color: "var(--text-3)" }}>
                  After sign up: set your prices, availability and UPI for payments. ID/KYC verification is completed in onboarding before you go live.
                </p>
              </>
            )}
          </>
        )}

        {phoneLogin ? <>
          <label htmlFor="login-phone" className={labelCls} style={{color:"var(--text-2)"}}>Mobile number</label>
          <div className="flex items-center rounded-[18px] overflow-hidden mb-2" style={inputStyle}>
            <span className="pl-4 pr-3 border-r font-bold shrink-0">+91</span>
            <input id="login-phone" name="username" type="tel" autoComplete="username" inputMode="tel"
              value={phone} placeholder="10-digit number" autoFocus
              onChange={e=>{setPhone(e.target.value.replace(/\D/g,"").replace(/^(?:91|0)(?=[6-9]\d{9}$)/,""));setError("");}}
              className="min-w-0 flex-1 py-4 px-3 text-base font-semibold outline-none bg-transparent" />
          </div>
          {phone.length>=10 && !phoneOk && <p role="alert" className="text-sm text-red-600">Enter a valid 10-digit Indian mobile number.</p>}
        </> : <>
        <label htmlFor="login-email" className={labelCls} style={{ color: "var(--text-3)" }}>Email</label>
        <input
          id="login-email" type="email"
          value={email}
          onChange={e => { setEmail(e.target.value); setError(""); }}
          className="w-full rounded-[18px] py-[15px] px-4 text-[15px] font-bold outline-none mb-4"
          style={inputStyle}
          placeholder="you@example.com"
          autoComplete={mode==="login"?"username":"email"}
          autoFocus={mode === "login"}
        />

        </>}
        {mode==="login" && <button type="button" className="block mb-3 py-2 underline text-sm font-semibold"
            onClick={()=>{setUseEmail(!useEmail);setError("");setShowPassword(false);setPassword("");}}>
            {useEmail?"Use mobile number instead":"Use email instead"}
        </button>}
        {mode !== "forgot" && (
          <>
            <label htmlFor="login-password" className={labelCls} style={{ color: "var(--text-3)" }}>
              {mode === "signup" ? "Create password" : "Password"}
            </label>
            <div className="flex items-center rounded-[18px] overflow-hidden mb-2" style={inputStyle}>
              <input
                id="login-password" type={showPassword ? "text" : "password"}
                value={password}
                onChange={e => { setPassword(e.target.value); setError(""); }}
                onKeyDown={e => { if (e.key === "Enter" && canSubmit && !loading) submit(); }}
                className="min-w-0 flex-1 py-[15px] px-4 text-[16px] font-bold outline-none bg-transparent"
                style={{ color: inputStyle.color }}
                placeholder={mode === "signup" ? "Min 8 characters, letter + number" : "Your password"}
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword(s => !s)}
                className="pr-4 text-[11px] font-black shrink-0"
                style={{ color: "var(--brand)" }}
              >
                {showPassword ? "HIDE" : "SHOW"}
              </button>
            </div>
            {mode === "signup" && password.length > 0 && !passwordOk && (
              <p className="text-[10px] font-bold mb-2" style={{ color: "var(--text-3)" }}>
                At least 8 characters with one letter and one number.
              </p>
            )}
          </>
        )}

        {mode === "signup" && (
          <>
            <label className={`${labelCls} mt-2`} style={{ color: "var(--text-3)" }}>Confirm password</label>
            <input
              type={showPassword ? "text" : "password"}
              value={confirm}
              onChange={e => { setConfirm(e.target.value); setError(""); }}
              className="w-full rounded-[18px] py-[15px] px-4 text-[15px] font-bold outline-none mb-2"
              style={inputStyle}
              placeholder="Repeat password"
              autoComplete="new-password"
            />
            {confirm.length > 0 && password !== confirm && (
              <p className="text-[10px] font-bold mb-2" style={{ color: "var(--danger)" }}>Passwords do not match</p>
            )}
          </>
        )}

        {error && (
          <p role="alert" className="text-[11px] font-bold mb-2 mt-2" style={{ color: "var(--danger)" }}>{error}</p>
        )}
        {notice && (
          <p className="text-[11px] font-bold mb-2 mt-2" style={{ color: "var(--success)" }}>{notice}</p>
        )}

        <button
          type="button"
          onClick={submit}
          disabled={loading || !canSubmit}
          className="w-full rounded-[16px] py-4 text-[14px] font-black active:scale-[0.97] disabled:opacity-40 transition-all shadow-md mt-4"
          style={{
            background: canSubmit ? "var(--gradient-cta)" : "var(--bg-elevated)",
            color: canSubmit ? "#FFFFFF" : "var(--text-3)",
            boxShadow: canSubmit ? "var(--shadow-brand)" : "none",
          }}
        >
          {loading
            ? "Please wait..."
            : mode === "login"
              ? "Log in →"
              : mode === "signup"
                ? userType === "worker" ? "Create Worker account →" : "Create Customer account →"
                : "Reset password"}
        </button>

        {mode === "login" && (
          <button
            type="button"
            onClick={() => router.push("/recover")}
            className="text-[11px] font-bold mt-4 self-center"
            style={{ color: "var(--brand)" }}
          >
            Forgot password or using an older account?
          </button>
        )}
        {mode === "forgot" && (
          <>
            <p className="text-[10px] font-medium mt-3 text-center" style={{ color: "var(--text-3)" }}>
              Password reset by email is coming soon. Until then, contact Kaizy support to reset your password.
            </p>
            <button
              type="button"
              onClick={() => switchMode("login")}
              className="text-[11px] font-bold mt-3 self-center"
              style={{ color: "var(--brand)" }}
            >
              ← Back to log in
            </button>
          </>
        )}

        <p className="text-xs leading-6 text-center mt-auto pt-6" style={{ color: "var(--text-3)" }}>
          By continuing you agree to Kaizy&apos;s{" "}
          <a className="underline font-semibold" href="/terms">Terms of Service</a> and{" "}
          <a className="underline font-semibold" href="/privacy">Privacy Policy</a>
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginContent />
    </Suspense>
  );
}
