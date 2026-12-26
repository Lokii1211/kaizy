"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "@/stores/ThemeStore";
import { useAuth } from "@/stores/AuthStore";
import { useI18n } from "@/components/I18nProvider";
import LoadingShell from "@/components/LoadingShell";
import { WorkerCardSkeleton } from "@/components/Skeletons";
import {cities,savedCity,currentPosition,tamilTrades} from "@/lib/browse";
import {Sun,Moon,Search,Mic,Navigation,MapPin,Siren,Zap,Wrench,Car,Snowflake,Hammer,PaintRoller,BrickWall,KeyRound,ChevronRight} from "lucide-react";

const MAPBOX_TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || "";

const TRADES = [
  { icon: "⚡", name: "Electrician", key: "electrician", color: "#FF6B00" },
  { icon: "🔧", name: "Plumber", key: "plumber", color: "#3B82F6" },
  { icon: "🚗", name: "Mechanic", key: "mechanic", color: "#8B5CF6" },
  { icon: "❄️", name: "AC Repair", key: "ac_repair", color: "#06B6D4" },
  { icon: "🪚", name: "Carpenter", key: "carpenter", color: "#F59E0B" },
  { icon: "🎨", name: "Painter", key: "painter", color: "#10B981" },
  { icon: "⚒️", name: "Mason", key: "mason", color: "#EF4444" },
  { icon: "🔒", name: "Locksmith", key: "locksmith", color: "#64748B" },
];

const tradeColors: Record<string, string> = {
  electrician: "#FF6B00",
  plumber: "#3B82F6",
  mechanic: "#8B5CF6",
  ac_repair: "#06B6D4",
  carpenter: "#F59E0B",
  painter: "#10B981",
  mason: "#EF4444",
  locksmith: "#64748B",
};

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

interface RealWorker {
  id: string;
  name: string;
  profile_photo?: string | null;
  trade: string;
  trade_primary: string;
  rating: number;
  totalJobs: number;
  verification_lvl: number;
  verified: boolean;
  is_online: boolean;
  rate: number;
  starting_price: number;
  cheapest_service: string;
  distance: number;
  distance_km: number;
  eta: number;
  eta_minutes: number;
  lat: number;
  lng: number;
}

function HirerHomePage() {
  const { isDark, toggle } = useTheme();
  const { userType, loading: authLoading } = useAuth();
  const { locale, setLocale } = useI18n();
  const router = useRouter();

  const [selectedTrade, setSelectedTrade] = useState<string | null>(null);
  const [location, setLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [locationName, setLocationName] = useState<string>("Detecting location...");
  const [results, setWorkers] = useState<RealWorker[]>([]);
  const [loadingWorkers, setLoadingWorkers] = useState<boolean>(true);
  const [highlightedWorkerId, setHighlightedWorkerId] = useState<string | null>(null);
  const [isVoiceListening, setIsVoiceListening] = useState<boolean>(false);
  const [workersUnavailable, setWorkersUnavailable] = useState<boolean>(true);

  const mapContainerRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mapRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const markersRef = useRef<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const userMarkerRef = useRef<any>(null);

  const [gpsError,setGpsError] = useState(false);
  const [locating,setLocating] = useState(false);
  const sequence = useRef(0);
  const request = useRef(0);
  const choose = useCallback((point?:{lat:number;lng:number;name?:string})=>{
    sequence.current++;
    request.current++;
    setGpsError(false);
    setLocating(false);
    setWorkers([]);
    setLoadingWorkers(true);
    setLocation(point || null);
    setLocationName(point?.name || "");
    try { sessionStorage.setItem("kaizy_browse_city",point?.name || ""); } catch {}
  },[]);
  useEffect(()=>{choose(savedCity());},[choose]);
  async function locate(){
    choose();
    const version=sequence.current;
    setLocating(true);
    try { const point=await currentPosition(); if(version===sequence.current) choose(point); }
    catch { if(version===sequence.current){setGpsError(true);setLocating(false);} }
  }

  const fetchNearbyWorkers = useCallback(async () => {
    if (!location) return;
    const token=++request.current;
    try {
      const queryParams = new URLSearchParams({
        lat: String(location.lat),
        lng: String(location.lng),
        radius: "20",
        limit:"20",
      });

      const res = await fetch(`/api/workers/nearby?${queryParams.toString()}`);
      const json = await res.json().catch(() => null);

      if (token !== request.current) return;
      if (res.ok && json?.success && json.data?.workers) {
        setWorkers(json.data.workers);
        setWorkersUnavailable(false);
      } else {
        // API/DB error (e.g. database not configured server-side): show the
        // unavailable state rather than claiming no workers are online.
        setWorkers([]);
        setWorkersUnavailable(true);
      }
    } catch (err) {
      if (token !== request.current) return;
      console.error("[fetchNearbyWorkers error]", err);
      setWorkers([]);
      setWorkersUnavailable(true);
    } finally {
      if (token===request.current) setLoadingWorkers(false);
    }
  }, [location]);

  useEffect(() => {
    fetchNearbyWorkers();
    const interval = setInterval(fetchNearbyWorkers, 30000);
    return () => clearInterval(interval);
  }, [fetchNearbyWorkers]);

  const workers = useMemo(()=>results.filter(w=>!selectedTrade || w.trade===selectedTrade),[results,selectedTrade]);
  const [mapReady,setMapReady] = useState(false);

  // ── 5. REAL MAPBOX MAP INITIALIZATION (Full bleed, 0 margin, zero controls) ──
  useEffect(() => {
    if (!MAPBOX_TOKEN || !mapContainerRef.current || !location) return;

    let isCancelled = false;

    const initializeMapbox = async () => {
      try {
        const mapboxglModule = (await import("mapbox-gl")).default;

        // Ensure mapbox-gl css is injected
        if (!document.getElementById("mapbox-gl-css")) {
          const link = document.createElement("link");
          link.id = "mapbox-gl-css";
          link.rel = "stylesheet";
          link.href = "https://api.mapbox.com/mapbox-gl-js/v3.3.0/mapbox-gl.css";
          document.head.appendChild(link);
        }

        if (isCancelled || !mapContainerRef.current) return;

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (mapboxglModule as any).accessToken = MAPBOX_TOKEN;

        if (!mapRef.current) {
          const map = new mapboxglModule.Map({
            container: mapContainerRef.current,
            style: isDark ? "mapbox://styles/mapbox/dark-v11" : "mapbox://styles/mapbox/light-v11",
            center: [location.lng, location.lat],
            zoom: 10,
            attributionControl: true,
          });

          map.on("load", () => {
            if (isCancelled) return;

            setMapReady(true);
            // ── User Pin: 16px Blue Circle with 32px Pulsing Ring ──
            const userPinEl = document.createElement("div");
            userPinEl.className = "kaizy-user-pin";
            userPinEl.innerHTML = `
              <div style="position:relative;width:32px;height:32px;display:flex;align-items:center;justify-content:center">
                <div style="position:absolute;inset:0;border-radius:50%;background:rgba(59,139,255,0.3);animation:gps-ring 2s infinite ease-out"></div>
                <div style="width:16px;height:16px;border-radius:50%;background:#3B82F6;border:3px solid #FFFFFF;box-shadow:0 2px 8px rgba(0,0,0,0.35);position:relative;z-index:2"></div>
              </div>
            `;

            userMarkerRef.current = new mapboxglModule.Marker({ element: userPinEl })
              .setLngLat([location.lng, location.lat])
              .addTo(map);
          });

          mapRef.current = map;
        } else {
          // Fly to updated coordinates if location changes
          mapRef.current.flyTo({
            center: [location.lng, location.lat],
            zoom: 10,
            duration: 1500,
          });
          if (userMarkerRef.current) {
            userMarkerRef.current.setLngLat([location.lng, location.lat]);
          }
        }
      } catch (e) {
        console.error("[Mapbox initialization]", e);
      }
    };

    initializeMapbox();

    return () => {
      isCancelled = true;
      mapRef.current?.remove(); mapRef.current=null; setMapReady(false);
    };
  }, [location, isDark]);

  // ── 6. RENDER WORKER DOTS ON MAP (32px Circle + Emoji + OnTap Bottom Sheet Highlight) ──
  useEffect(() => {
    if (!mapReady || !mapRef.current || !location) return;

    const renderWorkerMarkers = async () => {
      try {
        const mapboxglModule = (await import("mapbox-gl")).default;
        const map = mapRef.current;

        // Clear existing markers
        markersRef.current.forEach((m) => m.remove());
        markersRef.current = [];
        workers.slice(0, 20).forEach((w) => {
          const color = tradeColors[w.trade_primary || w.trade] || "#FF6B00";
          const icon = tradeIcons[w.trade_primary || w.trade] || "🔧";
          const isHighlighted = highlightedWorkerId === w.id;

          const dotEl = document.createElement("div");
          dotEl.className = "kaizy-worker-marker";
          dotEl.style.cursor = "pointer";
          dotEl.innerHTML = `
            <div style="
              width: 32px;
              height: 32px;
              border-radius: 50%;
              background: ${color};
              display: flex;
              align-items: center;
              justify-content: center;
              font-size: 15px;
              color: #FFFFFF;
              border: 2px solid #FFFFFF;
              box-shadow: ${isHighlighted ? `0 0 0 4px ${color}, 0 4px 12px rgba(0,0,0,0.4)` : "0 2px 8px rgba(0,0,0,0.3)"};
              transition: transform 0.2s ease;
              transform: ${isHighlighted ? "scale(1.2)" : "scale(1)"};
            ">
              ${icon}
            </div>
          `;

          // On tap: highlight worker and scroll card into view
          dotEl.addEventListener("click", () => {
            setHighlightedWorkerId(w.id);
            const cardEl = document.getElementById(`worker-card-${w.id}`);
            if (cardEl) {
              cardEl.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
            }
          });

          const marker = new mapboxglModule.Marker({ element: dotEl })
            .setLngLat([w.lng, w.lat])
            .addTo(map);

          markersRef.current.push(marker);
        });
      } catch (e) {
        console.error("[worker markers error]", e);
      }
    };

    renderWorkerMarkers();
  }, [workers, highlightedWorkerId, location,mapReady]);

  // Voice Search Handler
  const handleMicClick = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = window as any;
    const SpeechRecognitionAPI = w.SpeechRecognition || w.webkitSpeechRecognition;

    if (!SpeechRecognitionAPI) {
      router.push("/search");
      return;
    }

    const recognition = new SpeechRecognitionAPI();
    recognition.lang = locale === "ta" ? "ta-IN" : locale === "hi" ? "hi-IN" : "en-IN";
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => setIsVoiceListening(true);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    recognition.onresult = (event: any) => {
      const result = event.results[event.results.length - 1];
      const text = result[0].transcript;
      if (result.isFinal && text.trim()) {
        setIsVoiceListening(false);
        router.push(`/search?q=${encodeURIComponent(text.trim())}`);
      }
    };
    recognition.onerror = () => setIsVoiceListening(false);
    recognition.onend = () => setIsVoiceListening(false);
    recognition.start();
  }, [locale, router]);

  const ta=locale==="ta";
  const label=(en:string,tamil:string)=>ta?tamil:en;
  const city=cities.find(c=>c.name===locationName);
  return <div className="kaizy-home" lang={ta?"ta":"en"}>
    <header className="flex items-center gap-3">
      <Link href="/" className="flex items-center gap-2 text-2xl font-black tracking-tight mr-auto"><img src="/kaizy-logo.png" width="38" height="38" alt="" className="rounded-xl"/>Kaizy</Link>
      <button onClick={()=>setLocale(ta?"en":"ta")} className="font-bold">{ta?"English":"தமிழ்"}</button>
      <button aria-label={isDark?"Light mode":"Dark mode"} onClick={toggle}>{isDark?<Sun/>:<Moon/>}</button>
      {!authLoading && !userType && <Link href="/login" className="font-bold">{label("Log in","உள்நுழை")}</Link>}
    </header>
    <section className="khero">
      <div className="flex items-center gap-2 font-bold text-sm"><MapPin size={17}/> {label("Tamil Nadu","தமிழ்நாடு")}</div>
      <h1>{label("Who do you need nearby?","அருகில் யார் தேவை?")}</h1>
      <form action="/search" className="flex items-center rounded-2xl bg-white px-3 gap-2 text-slate-900">
        <button aria-label={label("Search","தேடு")}><Search size={22}/></button>
        <input name="q" aria-label={label("Service or name","சேவை அல்லது பெயர்")} className="flex-1 min-w-0 py-4 text-base" placeholder={label("Try plumber or AC repair","பிளம்பர், ஏசி பழுது")}/>
        <button type="button" aria-label={label("Voice search","குரல் தேடல்")} aria-pressed={isVoiceListening} onClick={handleMicClick}><Mic color={isVoiceListening?"red":"currentColor"}/></button>
      </form>
      <div className="flex flex-wrap gap-2 mt-3 max-[419px]:flex-col">
        <select aria-label={label("Browse by city","நகரம்")} className="min-w-0 flex-1 rounded-xl px-2 max-[419px]:w-full max-[419px]:flex-none" value={city?.name || ""} onChange={e=>choose(cities.find(c=>c.name===e.target.value))}>
          <option value="">{label("Browse by city","நகரம் தேர்வு")}</option>
          {cities.map(c=><option key={c.name} value={c.name}>{ta?c.ta:c.name}</option>)}
        </select>
        <button className="flex items-center justify-center gap-2 px-3 rounded-xl gps font-bold" disabled={locating} onClick={locate}><Navigation size={17}/>{locating?label("Locating…","தேடுகிறோம்…"):label("Use GPS","GPS பயன்படுத்து")}</button>
      </div>
      <p className="mt-3 text-sm" role="status">{gpsError?label("Location unavailable. Choose a city or allow GPS.","GPS கிடைக்கவில்லை. நகரம் தேர்வு செய்யவும்."):city?label("Distances from city centre. Confirm your address when booking.","நகர மையத்திலிருந்து தூரம். பதிவின்போது முகவரியை உறுதி செய்யவும்."):location?label("Using your current location","உங்கள் தற்போதைய இடம்"):label("Choose a city or use GPS anywhere in Tamil Nadu.","நகரம் தேர்வு செய்யவும் அல்லது GPS பயன்படுத்தவும்.")}</p>
    </section>
    <div className="flex items-center justify-between mb-3"><h2>{label("Services","சேவைகள்")}</h2><Link href="/emergency" className="flex items-center gap-2 font-bold"><Siren size={20} color="#ef4444"/>{label("Urgent help","அவசர உதவி")}</Link></div>
    <div className="kservices">{TRADES.map(({name,key},i)=>{
      const Icon=[Zap,Wrench,Car,Snowflake,Hammer,PaintRoller,BrickWall,KeyRound][i];
      return <button key={key} aria-pressed={selectedTrade===key} onClick={()=>setSelectedTrade(selectedTrade===key?null:key)}>
        <Icon size={24} strokeWidth={1.9}/>{ta?tamilTrades[key]:name}
      </button>})}</div>
    <section className="my-6">
      <div className="flex flex-wrap items-center justify-between mb-3 gap-2">
        <h2>{city?(ta?city.ta:city.name):label("Nearby","அருகில்")}{location?" · 20 km":""}</h2>
        {selectedTrade && <button onClick={()=>setSelectedTrade(null)} className="underline">{label("Clear filter","அனைத்தும்")}</button>}
      </div>
      <div aria-live="polite">
        {!location ? <p>{label("Select your area above to see available workers.","பணியாளர்களைப் பார்க்க மேலே இடத்தைத் தேர்வு செய்யவும்.")}</p> :
          loadingWorkers ? <WorkerCardSkeleton/> : workersUnavailable ? <p>{label("Search unavailable.","தேடல் கிடைக்கவில்லை.")} <button className="underline" onClick={()=>fetchNearbyWorkers()}>{label("Retry","மீண்டும் முயல்க")}</button></p> :
          !workers.length ? <p>{label("No matching workers online here. Try another service or check back later.","இப்போது இங்கு பணியாளர்கள் இல்லை. வேறு சேவையைத் தேர்வு செய்யவும்.")}</p> :
          <div className="grid sm:grid-cols-2 gap-3">{workers.map(w=><Link key={w.id} href={'/worker/'+w.id} id={'worker-card-'+w.id} className="kcard" data-active={w.id===highlightedWorkerId}>
            <span className="rounded-full p-3 bg-orange-100 text-orange-900 font-bold">{w.name[0]}</span>
            <div className="flex-1 min-w-0"><strong className="block truncate">{w.name}</strong><p className="text-sm capitalize">{ta && tamilTrades[w.trade] || w.trade.replaceAll("_"," ")} · {w.distance.toFixed(1)} km</p></div>
            <span>{w.rating>0?"★ "+w.rating.toFixed(1):label("New","புதியவர்")}</span><ChevronRight size={18}/>
          </Link>)}</div>}
      </div>
      <div ref={mapContainerRef} className="rounded-2xl mt-4 overflow-hidden" style={{height:MAPBOX_TOKEN && location?240:0}}/>
    </section>
    {!userType && <Link className="kcard font-bold" href="/login?role=worker&mode=signup"><Wrench/>{label("Join Kaizy as a worker","பணியாளராக இணையுங்கள்")}<ChevronRight className="ml-auto"/></Link>}
  </div>;
}

export default function HomePage() {
  const { userType } = useAuth();
  const router = useRouter();

  // ── ROLE CHECK: Workers go to /dashboard/worker ──
  useEffect(() => {
    if (userType === "worker") {
      router.replace("/dashboard/worker");
    }
  }, [userType, router]);

  if (userType === "worker") {
    return <LoadingShell />;
  }

  return <HirerHomePage />;
}
