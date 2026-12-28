"use client";

import { useState, useEffect, useRef, Suspense } from "react";
import Link from "next/link";
import {useI18n} from "@/components/I18nProvider";
import { useRouter, useSearchParams } from "next/navigation";
import { useTheme } from "@/stores/ThemeStore";
import { useBooking, type NearbyWorker } from "@/stores/BookingStore";
import { useAuth } from "@/stores/AuthStore";
import { formatPrice, formatPriceWithZero } from "@/lib/formatters";
import UserAvatar from "@/components/UserAvatar";
import LoadingShell from "@/components/LoadingShell";

// ============================================================
// Kaizy v10.0 — BOOKING FLOW (Stitch Digital Artisan)
// Epilogue headlines · JetBrains Mono data · Gradient CTAs
// Select → Match → Accept → Track → Chat → Pay → Review
// ============================================================

const tradeProblems: Record<string, string[]> = {
  "Locksmith": ["Lock repair","Key replacement","Other"],
  "Electrician": ["MCB Tripping", "Fan Not Working", "Wiring Issue", "AC Points", "Short Circuit", "Inverter Install", "Other"],
  "Plumber": ["Pipe Leak", "Tap Repair", "Drainage Block", "Water Tank", "Bathroom Fitting", "Other"],
  "Mechanic": ["Car Breakdown", "Engine Issue", "Battery Dead", "Oil Change", "Brake Problem", "Other"],
  "AC Repair": ["Not Cooling", "Gas Refill", "Compressor Issue", "Noise Problem", "Installation", "Other"],
  "Puncture": ["Tyre Puncture", "Tyre Replacement", "Air Fill", "Other"],
  "Carpenter": ["Door Repair", "Shelf Install", "Furniture Repair", "Window Fix", "Other"],
  "Painter": ["Room Paint", "Touch Up", "Waterproofing", "Texture Finish", "Other"],
  "Mason": ["Wall Repair", "Tile Work", "Plastering", "Waterproofing", "Other"],
};

function BookingContent() {
  const {locale}=useI18n();
  const l=(en:string,ta:string)=>locale==="ta"?ta:en;
  const {} = useTheme();
  const { userType,user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { state, startSearch, selectWorker, confirmBooking, cancelBooking, resetBooking, calculatePricing } = useBooking();

  useEffect(() => {
    if (userType === "worker") router.replace("/dashboard/worker");
  }, [userType, router]);

  const [selectedTrade, setSelectedTrade] = useState("Electrician");
  const [selectedProblem, setSelectedProblem] = useState("");
  const [chatInput, setChatInput] = useState("");
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewTags, setReviewTags] = useState<string[]>(["On Time", "Good Work"]);
  const chatRef = useRef<HTMLDivElement>(null);
  const [locationLabel, setLocationLabel] = useState("Choose the service address");
  const [locationCoords, setLocationCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [customProblem, setCustomProblem] = useState("");
  const [showAddressSearch, setShowAddressSearch] = useState(true);
  const [addressQuery, setAddressQuery] = useState("");
  const [addressResults, setAddressResults] = useState<Array<{ place_name: string; center: [number, number] }>>([]);
  const [addressSearching, setAddressSearching] = useState(false);
  const [locationVerified, setLocationVerified] = useState(false);
  const [surgeMultiplier, setSurgeMultiplier] = useState<number | null>(null);

  const [bookingMode, setBookingMode] = useState<"instant" | "scheduled">("instant");
  const [scheduledTime, setScheduledTime] = useState("");

  // Restore selection from URL params or sessionStorage on mount
  useEffect(() => {
    try {
      const key=searchParams.get("trade")?.toLowerCase().replaceAll("_"," ");
      const urlTrade=Object.keys(tradeProblems).find(name=>name.toLowerCase()===key);
      if(searchParams.has("mode")){
        setBookingMode(searchParams.get("mode")==="scheduled"?"scheduled":"instant");
        setScheduledTime(searchParams.get("slot") || "");
      }
      const urlProblem = searchParams.get("problem");
      if (urlTrade && tradeProblems[urlTrade]) {
        setSelectedTrade(urlTrade);
      }
      if (urlProblem) {
        setSelectedProblem(urlProblem);
      }
      const saved = sessionStorage.getItem("kaizy_booking_form_state");
      if (saved && !urlTrade && !searchParams.has("mode")) {
        const parsed = JSON.parse(saved);
        if (!urlTrade && parsed.selectedTrade && tradeProblems[parsed.selectedTrade]) {
          setSelectedTrade(parsed.selectedTrade);
        }
        if (!urlProblem && parsed.selectedProblem) {
          setSelectedProblem(parsed.selectedProblem);
        }
        if (parsed.bookingMode) setBookingMode(parsed.bookingMode);
        if (parsed.scheduledTime) setScheduledTime(parsed.scheduledTime);
      }
    } catch {}
  }, [searchParams]);

  // Persist form state to sessionStorage
  useEffect(() => {
    try {
      sessionStorage.setItem(
        "kaizy_booking_form_state",
        JSON.stringify({
          selectedTrade,
          selectedProblem,
          bookingMode,
          scheduledTime,
        })
      );
    } catch {}
  }, [selectedTrade, selectedProblem, bookingMode, scheduledTime]);

  const [savedAddresses,setSavedAddresses]=useState<Array<{id:string;label:string;address:string;landmark?:string|null;latitude:number|null;longitude:number|null;is_default:boolean}>>([]);
  const [savedState,setSavedState]=useState<"loading"|"ready"|"error">("loading");
  useEffect(()=>{
    const c=new AbortController();
    setSavedAddresses([]);setSavedState("loading");
    if(!user?.id||userType!=="hirer")return()=>c.abort();
    fetch("/api/saved-addresses",{cache:"no-store",signal:c.signal}).then(async r=>{const j=await r.json();if(!r.ok||!j.success||!Array.isArray(j.data))throw Error();if(!c.signal.aborted){setSavedAddresses(j.data);setSavedState("ready");}}).catch(()=>{if(!c.signal.aborted)setSavedState("error");});
    return()=>c.abort();
  },[user?.id,userType]);
  const [addressNotice,setAddressNotice] = useState("");
  const pointVersion=useRef(0);

  const chooseSaved=(a:typeof savedAddresses[number])=>{
    ++pointVersion.current;setAddressSearching(false);setAddressResults([]);setAddressNotice("");
    setAddressQuery(a.address);setLocationLabel([a.address,a.landmark].filter(Boolean).join(", "));
    const valid=a.latitude!=null&&a.longitude!=null&&Number.isFinite(Number(a.latitude))&&Number.isFinite(Number(a.longitude))&&Math.abs(Number(a.latitude))<=90&&Math.abs(Number(a.longitude))<=180;
    setLocationCoords(valid?{lat:Number(a.latitude),lng:Number(a.longitude)}:null);setLocationVerified(valid);setShowAddressSearch(!valid);
    if(!valid)setAddressNotice(l("This address has no saved GPS location. Find the address or attach GPS first.","இந்த முகவரிக்கு GPS இருப்பிடம் இல்லை. முகவரியைத் தேடவும் அல்லது GPS இணைக்கவும்."));
  };
  const carriedAddress=searchParams.get("addressId");
  const appliedAddress=useRef<string|null>(null);
  useEffect(()=>{if(!carriedAddress||appliedAddress.current===carriedAddress)return;const address=savedAddresses.find(a=>a.id===carriedAddress);if(address){appliedAddress.current=carriedAddress;chooseSaved(address);}},[carriedAddress,savedAddresses]);
  // Address search via Nominatim (no token needed, India-biased)
  const searchAddress = async (query: string) => {
    if (!query.trim() || query.length < 3) { setAddressResults([]); return; }
    const version=++pointVersion.current;
    setAddressNotice(""); setAddressSearching(true);
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&countrycodes=in&limit=5&addressdetails=1`,
        { headers: { "Accept-Language": "en", "User-Agent": "Kaizy-App/1.0" } }
      );
      const data = await res.json();
      if(version!==pointVersion.current)return;
      if(!data.length)setAddressNotice("No address found. Try a nearby landmark.");
      setAddressResults(
        data.map((f: { display_name: string; lon: string; lat: string }) => ({
          place_name: f.display_name,
          center: [parseFloat(f.lon), parseFloat(f.lat)] as [number, number],
        }))
      );
    } catch { if(version===pointVersion.current)setAddressNotice("Address lookup unavailable. Try GPS."); }
    setAddressSearching(false);
  };

  // Fetch surge multiplier when trade changes
  useEffect(() => {
    const tradeKeyMap: Record<string, string> = {
      "Electrician": "electrician", "Plumber": "plumber", "Mechanic": "mechanic",
      "AC Repair": "ac_repair", "Carpenter": "carpenter", "Painter": "painter", "Mason": "mason",
    };
    const tradeKey = tradeKeyMap[selectedTrade] || selectedTrade.toLowerCase();
    fetch(`/api/pricing/surge?trade=${tradeKey}`)
      .then(r => r.json())
      .then(d => setSurgeMultiplier(d.multiplier > 1.05 ? d.multiplier : null))
      .catch(() => setSurgeMultiplier(null));
  }, [selectedTrade]);

  // Auto-scroll chat
  useEffect(() => {
    chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight, behavior: "smooth" });
  }, [state.messages.length]);

  // A Tamil Nadu service slot always follows IST, even from a different device timezone.
  const localIST=(ts:number)=>new Date(ts+19800000).toISOString().slice(0,16);
  const getTimeSlots=()=>[0,1].flatMap(day=>[9,13,17,18,19,20].map(hour=>{
    const value=localIST(Date.now()+day*86400000).slice(0,10)+"T"+String(hour).padStart(2,"0")+":00+05:30";
    return {value:new Date(value).toISOString(),icon:hour<17?"☀️":"🌇",label:(day?"Tomorrow ":"Today ")+(hour%12 || 12)+(hour<12?" AM":" PM")};
  })).filter(s=>Date.parse(s.value)>Date.now());
  if (state.status === "idle") {
    return (
      <div className="kaizy-workspace min-h-screen pb-20" style={{ background: "var(--bg-app)" }}>
        <div className="px-5 pt-5 pb-3">
          <div className="flex items-center gap-3 mb-5">
            <Link href="/" aria-label="Go back" className="w-9 h-9 rounded-xl flex items-center justify-center active:scale-90 transition-transform"
                  style={{ background: "var(--bg-surface)" }}>
              <span className="text-[14px]">←</span>
            </Link>
            <h1 className="text-[16px] font-black tracking-tight" style={{ color: "var(--text-1)", fontFamily: "'Epilogue', sans-serif" }}>{l("Book a worker","பணியாளரை முன்பதிவு செய்க")}</h1>
          </div>

          {state.error && <p className="mb-4 text-sm" role="alert">{state.error}</p>}
          {searchParams.has("workerId") && <p className="mb-4 text-sm">Requesting the selected worker only. <a className="underline" href="/booking">Choose another worker</a></p>}
          {/* ═══ DUAL-TRACK MODE SELECTOR ═══ */}
          <div className="grid grid-cols-2 gap-2.5 mb-5">
            <button onClick={() => setBookingMode("instant")} aria-pressed={bookingMode==="instant"}
                    className="rounded-[18px] p-4 text-left active:scale-[0.96] transition-all"
                    style={{
                      background: bookingMode === "instant" ? "var(--gradient-cta)" : "var(--bg-card)",
                      boxShadow: bookingMode === "instant" ? "var(--shadow-brand)" : "none",
                    }}>
              <span className="text-[28px] block mb-2">⚡</span>
              <p className="text-[13px] font-black" style={{ color: bookingMode === "instant" ? "#fff" : "var(--text-1)" }}>
                {l("Book now","இப்போது பதிவு")}
              </p>
              <p className="text-[9px] font-medium mt-0.5" style={{ color: bookingMode === "instant" ? "rgba(255,255,255,0.7)" : "var(--text-3)" }}>
                {l("Find available workers nearby","அருகிலுள்ள பணியாளர்களைத் தேடு")}
              </p>
            </button>
            <button onClick={() => setBookingMode("scheduled")} aria-pressed={bookingMode==="scheduled"}
                    className="rounded-[18px] p-4 text-left active:scale-[0.96] transition-all"
                    style={{
                      background: bookingMode === "scheduled" ? "var(--bg-card)" : "var(--bg-card)",
                      border: bookingMode === "scheduled" ? "2px solid var(--brand)" : "2px solid transparent",
                    }}>
              <span className="text-[28px] block mb-2">📅</span>
              <p className="text-[13px] font-black" style={{ color: "var(--text-1)" }}>
                {l("Schedule","நேரம் தேர்வு")}
              </p>
              <p className="text-[9px] font-medium mt-0.5" style={{ color: "var(--text-3)" }}>
                {l("Choose a later appointment","பின்னர் சேவை பெற நேரம் தேர்வு")}
              </p>
            </button>
          </div>

          {/* Schedule Time Slots (only for scheduled mode) */}
          {bookingMode === "scheduled" && (
            <div className="mb-5">
              <p className="text-[10px] font-bold uppercase tracking-widest mb-2" style={{ color: "var(--text-3)" }}>{l("Appointment time · IST","சேவை நேரம் · இந்திய நேரம்")}</p>
              <label className="block text-sm mb-3">{l("Date and time (up to 7 days)","தேதி மற்றும் நேரம் (7 நாட்கள் வரை)")}
                <input className="block p-3 border rounded-xl w-full min-w-0" type="datetime-local"
                  min={localIST(Date.now()+60000)} max={localIST(Date.now()+604800000)}
                  value={Number.isFinite(Date.parse(scheduledTime))?localIST(Date.parse(scheduledTime)):""}
                  onChange={e=>{const timestamp=Date.parse(e.target.value+"+05:30");setScheduledTime(Number.isFinite(timestamp)?new Date(timestamp).toISOString():"")}} />
              </label>
              <p className="mb-3 text-sm" role="status">{l("The worker must accept now. Service starts at the selected time.","பணியாளர் இப்போது ஒப்புக்கொள்ள வேண்டும். தேர்ந்தெடுத்த நேரத்தில் சேவை தொடங்கும்.")}</p>
              <div className="grid grid-cols-2 gap-2">
                {getTimeSlots().map(slot => (
                  <button key={slot.value} onClick={() => setScheduledTime(slot.value)}
                          className="rounded-[14px] p-3 flex items-center gap-2.5 active:scale-95 transition-all"
                          style={{
                            background: scheduledTime === slot.value ? "var(--brand-tint)" : "var(--bg-surface)",
                            border: scheduledTime === slot.value ? "2px solid var(--brand)" : "2px solid transparent",
                          }}>
                    <span className="text-[18px]">{slot.icon}</span>
                    <span className="text-[10px] font-bold" style={{ color: scheduledTime === slot.value ? "var(--brand)" : "var(--text-2)" }}>{slot.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Trade selection */}
          <p className="text-[10px] font-bold uppercase tracking-widest mb-2" style={{ color: "var(--text-3)" }}>{l("Choose a service","சேவை தேர்வு")}</p>
          <div className="flex gap-2 overflow-x-auto no-scrollbar mb-5 pb-1">
            {Object.keys(tradeProblems).filter(t => t !== "All").map(trade => (
              <button key={trade} disabled={searchParams.has("workerId") && trade!==selectedTrade} onClick={() => { setSelectedTrade(trade); setSelectedProblem(""); }}
                      className="shrink-0 rounded-full px-4 py-2.5 text-[11px] font-bold active:scale-95 transition-all"
                      style={{
                        background: selectedTrade === trade ? "var(--brand)" : "var(--bg-surface)",
                        color: selectedTrade === trade ? "#FFFFFF" : "var(--text-2)",
                        boxShadow: selectedTrade === trade ? "var(--shadow-brand)" : "none",
                      }}>
                {trade}
              </button>
            ))}
          </div>

          {/* Problem selection */}
          <p className="text-[10px] font-bold uppercase tracking-widest mb-2" style={{ color: "var(--text-3)" }}>What&apos;s the problem?</p>
          <div className="grid grid-cols-2 gap-2.5 mb-5">
            {(tradeProblems[selectedTrade] || []).map(problem => (
              <button key={problem} onClick={() => { setSelectedProblem(problem); if (problem !== "Other") setCustomProblem(""); }}
                      className="rounded-[14px] p-3.5 text-left active:scale-[0.96] transition-all"
                      style={{
                        background: selectedProblem === problem ? "var(--brand-tint)" : "var(--bg-surface)",
                        boxShadow: selectedProblem === problem ? "0 0 0 2px var(--brand)" : "none",
                      }}>
                <p className="text-[11px] font-bold" style={{ color: "var(--text-1)" }}>
                  {problem === "Other" ? "✍️ Other" : problem}
                </p>
                {problem === "Other" && <p className="text-[8px] font-medium mt-0.5" style={{ color: "var(--text-3)" }}>Describe your issue</p>}
              </button>
            ))}
          </div>

          {/* Manual problem description */}
          {selectedProblem === "Other" && (
            <div className="mb-4">
              <textarea
                value={customProblem}
                onChange={e => setCustomProblem(e.target.value)}
                placeholder="Describe your problem in detail... (e.g., 'My geyser is leaking from the top connection')"
                className="w-full rounded-[12px] p-3 text-[12px] outline-none resize-none"
                rows={3}
                style={{
                  background: "var(--bg-card)",
                  color: "var(--text-1)",
                  border: customProblem.trim() ? "2px solid var(--brand)" : "2px solid var(--border-1)",
                }}
              />
              <p className="text-[9px] mt-1 px-1" style={{ color: "var(--text-3)" }}>
                💡 The more detail you provide, the better the worker can prepare
              </p>
            </div>
          )}

          <div className="khistory-card mb-4"><div className="ops-head"><h2 className="font-bold">{l("Saved service addresses","சேமித்த சேவை முகவரிகள்")}</h2><Link href="/saved-addresses" className="khistory-secondary">{l("Manage","நிர்வகி")}</Link></div>
            {savedState==="loading"?<p className="ops-muted">{l("Loading addresses…","முகவரிகள் ஏற்றப்படுகின்றன…")}</p>:savedState==="error"?<p role="alert" className="ops-muted">{l("Saved addresses unavailable. Search or use GPS below.","சேமித்த முகவரிகள் கிடைக்கவில்லை. கீழே தேடவும் அல்லது GPS பயன்படுத்தவும்.")}</p>:!savedAddresses.length?<p className="ops-muted">{l("No saved addresses. Search or use GPS below.","முகவரிகள் இல்லை. கீழே தேடவும் அல்லது GPS பயன்படுத்தவும்.")}</p>:[...savedAddresses].sort((a,b)=>Number(b.is_default)-Number(a.is_default)).map(a=><button key={a.id} type="button" className="ks-row" onClick={()=>chooseSaved(a)}><span className="ks-row-text"><strong>{a.label}{a.is_default?" · "+l("Default","இயல்புநிலை"):""}</strong><small>{a.address}</small><small>{a.latitude!=null&&a.longitude!=null?l("Saved location attached","இருப்பிடம் இணைக்கப்பட்டது"):l("Location required","இருப்பிடம் தேவை")}</small></span><span aria-hidden>→</span></button>)}
          </div>
          {/* Location — Editable with Mapbox Geocoding */}
          <div className="rounded-[16px] p-4 mb-4" style={{ background: "var(--bg-card)", boxShadow: locationVerified ? "0 0 0 1.5px var(--success)" : "none" }}>
            <div className="flex items-center gap-2 mb-2">
              <span style={{ color: locationVerified ? "var(--success)" : "var(--brand)" }}>{locationVerified ? "✅" : "📍"}</span>
              <div className="flex-1">
                <p className="text-[12px] font-bold" style={{ color: "var(--text-1)" }}>{locationLabel}</p>
                <p className="text-[10px]" style={{ color: locationVerified ? "var(--success)" : "var(--text-3)" }}>
                  {locationVerified ? l("Service location selected","சேவை இருப்பிடம் தேர்வு") : l("Select service location","சேவை இருப்பிடம் தேர்வு செய்க")}
                </p>
              </div>
              <button onClick={() => setShowAddressSearch(!showAddressSearch)}
                      className="text-[11px] font-bold px-2 py-1 rounded-lg active:scale-95"
                      style={{ color: "var(--brand)", background: "var(--brand-tint)" }}>
                ✏️ {showAddressSearch ? "Close" : "Edit"}
              </button>
            </div>

            {/* Address Search Panel */}
            {showAddressSearch && (
              <div className="mt-2 space-y-2">
                <div className="relative">
                  <input
                    type="text"
                    value={addressQuery}
                    aria-label="Service address" onChange={(e) => { ++pointVersion.current; setAddressSearching(false); setAddressQuery(e.target.value); setAddressResults([]); setAddressNotice(""); setLocationVerified(false); }}
                    onKeyDown={e=>{if(e.key==="Enter")searchAddress(addressQuery);}}
                    placeholder="Search address... (e.g., MG Road, Coimbatore)"
                    className="w-full rounded-lg px-3 py-2.5 text-[12px] outline-none"
                    style={{ background: "var(--bg-elevated)", color: "var(--text-1)", border: "1px solid var(--border-1)" }}

                  />
                  {addressSearching && (
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full skeleton" />
                  )}
                </div>

                <button className="min-h-11 underline text-sm" disabled={addressSearching || addressQuery.trim().length<3} onClick={()=>searchAddress(addressQuery)}>Find address</button>
                {addressNotice && <p role="status">{addressNotice}</p>}
                {/* Search Results */}
                {addressResults.length > 0 && (
                  <div className="rounded-lg overflow-hidden" style={{ border: "1px solid var(--border-1)" }}>
                    {addressResults.map((result, i) => (
                      <button key={i} onClick={() => {
                        ++pointVersion.current;setAddressSearching(false);
                        setLocationLabel(result.place_name.split(',').slice(0, 3).join(','));
                        setLocationCoords({ lat: result.center[1], lng: result.center[0] });
                        setLocationVerified(true);
                        setShowAddressSearch(false);
                        setAddressResults([]);
                        setAddressQuery("");
                      }} className="w-full flex items-center gap-2 px-3 py-2.5 text-left active:scale-[0.98] transition-all"
                              style={{ background: "var(--bg-elevated)", borderBottom: i < addressResults.length - 1 ? "1px solid var(--border-1)" : "none" }}>
                        <span className="text-[14px]">📍</span>
                        <p className="text-[11px] font-medium flex-1" style={{ color: "var(--text-1)" }}>
                          {result.place_name}
                        </p>
                      </button>
                    ))}
                  </div>
                )}

                <button onClick={() => {
                  const version=++pointVersion.current;
                  setAddressSearching(false);
                  setLocationVerified(false);
                  setAddressResults([]);
                  const denied=()=>{if(version===pointVersion.current)setAddressNotice("GPS unavailable. Search for your address instead.");};
                  if(!navigator.geolocation) return denied();
                  setAddressNotice("Locating…");
                  navigator.geolocation.getCurrentPosition(({coords})=>{
                    if(version!==pointVersion.current)return;
                    setLocationCoords({lat:coords.latitude,lng:coords.longitude});
                    setLocationLabel("GPS · "+coords.latitude.toFixed(5)+", "+coords.longitude.toFixed(5));
                    setLocationVerified(true);
                    setShowAddressSearch(false);
                    setAddressNotice("");
                  },denied,{timeout:10000,enableHighAccuracy:true});
                }} className="w-full rounded-lg py-2 text-[11px] font-bold active:scale-[0.98]"
                        style={{ background: "var(--brand-tint)", color: "var(--brand)", border: "1px solid var(--brand)" }}>
                  📡 Use Current GPS Location
                </button>

              </div>
            )}
          </div>

          {/* Price estimate */}
          <div className="rounded-[16px] p-4 mb-4" style={{ background: "var(--bg-card)", boxShadow: "var(--shadow-sm)" }}>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[9px] font-bold uppercase tracking-wider" style={{ color: "var(--text-3)" }}>Estimated Price</p>
                <p className="text-[18px] font-black" style={{ color: "var(--brand)", fontFamily: "'JetBrains Mono', monospace" }}>
                  {selectedProblem ? "View worker estimates" : "Select a problem"}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[9px]" style={{ color: "var(--text-3)" }}>Final price based on</p>
                <p className="text-[9px] font-semibold" style={{ color: "var(--text-2)" }}>work done + materials</p>
              </div>
            </div>
            {selectedProblem && (
              <p className="text-[8px] mt-1" style={{ color: "var(--text-3)" }}>
                💡 Price varies by complexity, distance, time of day & worker experience
              </p>
            )}
          </div>

          {/* Location not verified warning */}
          {!locationVerified && selectedProblem && (
            <p className="text-[10px] font-semibold mb-2 px-1" style={{ color: "var(--error)" }}>
              ⚠️ Please verify your location on the map before booking
            </p>
          )}

          {/* Find button */}
          <button
            onClick={() => {
              const problem = selectedProblem === "Other" ? (customProblem.trim() || "General Issue") : selectedProblem;
              if (problem && locationVerified) {
                if (!locationCoords) return;
                let slot:string|undefined;
                if(bookingMode==="scheduled"){
                  const time=Date.parse(scheduledTime);
                  if(!Number.isFinite(time)||time<=Date.now()||time>Date.now()+604800000){alert("Choose a future time within 7 days.");return;}
                  slot=new Date(time).toISOString();
                }
                startSearch(selectedTrade,problem,{...locationCoords,label:locationLabel,slot,workerId:searchParams.get("workerId")||undefined});
              }
            }}
            disabled={!selectedProblem || !locationVerified || (selectedProblem === "Other" && !customProblem.trim()) || (bookingMode === "scheduled" && !scheduledTime)}
            className="w-full rounded-[16px] py-4 text-[14px] font-black text-white active:scale-[0.97] transition-all disabled:opacity-40"
            style={{ background: selectedProblem && locationVerified ? "var(--gradient-cta)" : "var(--bg-elevated)", boxShadow: selectedProblem && locationVerified ? "var(--shadow-brand)" : "none" }}>
            {locationVerified ? "🔍 Find Workers Near Me" : "📍 Verify Location First"}
          </button>
        </div>
      </div>
    );
  }

  // ── STEP 2: SEARCHING (Uber radar animation) ──
  if (state.status === "searching") {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center" style={{ background: "var(--bg-app)" }}>
        <div className="relative mb-8" style={{ width: 120, height: 120 }}>
          <div className="absolute inset-0 rounded-full border-2" style={{ borderColor: "var(--brand)", opacity: 0.3, animation: "ring-expand 2s ease-out infinite" }} />
          <div className="absolute inset-0 rounded-full border-2" style={{ borderColor: "var(--brand)", opacity: 0.3, animation: "ring-expand 2s ease-out infinite 0.6s" }} />
          <div className="absolute inset-0 rounded-full border-2" style={{ borderColor: "var(--brand)", opacity: 0.3, animation: "ring-expand 2s ease-out infinite 1.2s" }} />
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-16 h-16 rounded-full flex items-center justify-center text-[28px]"
               style={{ background: "var(--brand)" }}>📍</div>
        </div>
        <p className="text-[16px] font-black tracking-tight" style={{ color: "var(--text-1)", fontFamily: "'Epilogue', sans-serif" }}>{state.selectedWorker?"Sending request…":"Finding workers…"}</p>
        <p className="text-[11px] mt-1 font-medium" style={{ color: "var(--text-3)" }}>Searching {selectedTrade}s near you for {selectedProblem}</p>
        <button hidden={!!state.selectedWorker} onClick={cancelBooking} className="mt-6 text-[11px] font-bold px-6 py-2 rounded-full"
                style={{ background: "var(--bg-surface)", color: "var(--danger)" }}>Cancel</button>
      </div>
    );
  }

  // ── STEP 3: MATCHING (Uber worker list) ──
  if (state.status === "matching") {
    return (
      <div className="min-h-screen flex flex-col" style={{ background: "var(--bg-app)" }}>
        {/* Map */}
        <div className="flex-1 relative overflow-hidden" style={{ background: "var(--map-bg)", minHeight: 200 }}>
          <div className="map-road-h" style={{ top: "40%", opacity: 0.5 }} />
          <div className="map-road-v" style={{ left: "50%", opacity: 0.4 }} />
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-10 rounded-[20px] px-4 py-[5px] text-[11px] font-bold glass"
               style={{ color: "var(--brand)", border: "1px solid var(--brand)" }}>
            {state.matchedWorkers.length} {selectedTrade}s found nearby
          </div>
          {/* Pulse center */}
          <div className="absolute" style={{ top: "45%", left: "50%", transform: "translate(-50%,-50%)" }}>
            <div className="absolute inset-0 rounded-full border-2" style={{ width: 80, height: 80, left: -40, top: -40, borderColor: "rgba(255,107,0,0.3)", animation: "ring-expand 2s ease-out infinite" }} />
            <div className="w-12 h-12 rounded-full flex items-center justify-center text-[20px]" style={{ background: "var(--brand)" }}>📍</div>
          </div>
        </div>

        {/* Bottom sheet */}
        <div className="shrink-0 p-5 anim-up" style={{ background: "var(--bg-app)" }}>
          <p className="text-[15px] font-black tracking-tight mb-1" style={{ color: "var(--text-1)", fontFamily: "'Epilogue', sans-serif" }}>{state.matchedWorkers.length} workers found</p>
          <p className="text-[10px] mb-3 font-medium" style={{ color: "var(--text-3)" }}>{state.matchedWorkers.length?"Select a worker to request their service.":"No available match within 10 km. Try another address or worker."}</p>

          <button onClick={resetBooking} className="underline text-sm py-3">Change search</button>
          <div className="flex flex-col gap-2 mb-3 max-h-[240px] overflow-y-auto">
            {state.matchedWorkers.map((w, i) => {
              const pricing = calculatePricing(w.price, w.dist, "normal");
              return (
                <button key={w.id} onClick={() => selectWorker(w)}
                        className="flex items-center gap-3 rounded-[14px] p-3 text-left active:scale-[0.98] transition-all"
                        style={{
                          background: state.selectedWorker?.id === w.id ? "var(--brand-tint)" : "var(--bg-card)",
                          border: state.selectedWorker?.id === w.id ? "2px solid var(--brand)" : "2px solid transparent",
                        }}>
                  <UserAvatar name={w.name} size={44} />
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] font-extrabold" style={{ color: "var(--text-1)" }}>
                      {w.name} <span style={{ color: "var(--warning)" }}>⭐{w.rating}</span>
                    </p>
                    <p className="text-[10px]" style={{ color: "var(--text-3)" }}>
                      {w.tradeIcon} {w.trade} {w.verified ? "· Verified ✓" : ""}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[13px] font-black" style={{ color: "var(--success)" }}>{w.eta} min</p>
                    <p className="text-[9px]" style={{ color: "var(--text-3)" }}>starts from</p>
                    <p className="text-[13px] font-extrabold" style={{ color: "var(--text-1)" }}>{formatPrice(pricing.base)}</p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Pricing breakdown */}
          {state.pricing && (
            <div className="rounded-[12px] p-3 mb-3 animate-scale-in" style={{ background: "var(--bg-card)", border: "1px solid var(--border-1)" }}>
              <div className="flex items-center justify-between mb-2">
                <p className="text-[10px] font-bold" style={{ color: "var(--text-3)" }}>PRICE ESTIMATE (starts from)</p>
                {surgeMultiplier && (
                  <span className="rounded-full px-2 py-0.5 text-[9px] font-black"
                    style={{ background: "rgba(255,107,0,0.15)", color: "#FF6B00", border: "1px solid rgba(255,107,0,0.3)" }}>
                    ⚡ {surgeMultiplier.toFixed(1)}× surge
                  </span>
                )}
              </div>
              <div className="space-y-1 text-[11px]">
                <div className="flex justify-between"><span style={{ color: "var(--text-2)" }}>Base inspection fee</span><span style={{ color: "var(--text-1)" }} className="font-bold">{formatPrice(state.pricing.base)}</span></div>
                {state.pricing.distanceFee > 0 && <div className="flex justify-between"><span style={{ color: "var(--text-2)" }}>Visit charge ({state.selectedWorker?.dist}km)</span><span style={{ color: "var(--text-2)" }} className="font-bold">+{formatPrice(state.pricing.distanceFee)}</span></div>}
                <div className="border-t pt-1 mt-1 flex justify-between" style={{ borderColor: "var(--border-1)" }}>
                  <span className="font-extrabold" style={{ color: "var(--text-1)" }}>Starts from</span>
                  <span className="text-[14px] font-black" style={{ color: "var(--brand)" }}>{formatPrice(state.pricing.grandTotal)}</span>
                </div>
                <p className="text-[8px] mt-1" style={{ color: "var(--text-3)" }}>
                  💡 Final price after worker inspects. Includes labour + materials used.
                </p>
              </div>
            </div>
          )}

          <button onClick={confirmBooking} disabled={!state.selectedWorker}
                  className="w-full rounded-[16px] py-4 text-[14px] font-black text-white active:scale-[0.97] transition-all disabled:opacity-40 mb-16"
                  style={{ background: state.selectedWorker ? "var(--gradient-cta)" : "var(--bg-elevated)", boxShadow: state.selectedWorker ? "var(--shadow-brand)" : "none" }}>
            {state.selectedWorker ? `Book ${state.selectedWorker.name} — from ${formatPrice(state.pricing?.base)}` : "Select a worker"}
          </button>
        </div>
      </div>
    );
  }

  if(state.status==="matched") return (
    <section className="p-6 text-center space-y-5" aria-live="polite">
      <h1 className="font-bold text-xl">Waiting for {state.selectedWorker?.name || "a worker"}</h1>
      <p>Request sent. Your booking is confirmed only when the worker accepts.</p>
      {state.servicePoint?.slot && <p>{new Date(state.servicePoint.slot).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})} IST</p>}
      {state.error && <p role="alert">{state.error}</p>}
      <button className="underline p-3" onClick={cancelBooking}>Cancel request</button>
      <Link href="/my-bookings" className="block underline">My bookings</Link>
    </section>
  );
  return null;
}

export default function BookingPage() {
  return (
    <Suspense fallback={<LoadingShell />}>
      <BookingContent />
    </Suspense>
  );
}
