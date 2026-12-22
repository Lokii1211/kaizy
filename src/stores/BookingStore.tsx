"use client";
import { createContext, useContext, useState, useCallback, ReactNode, useEffect, useRef } from "react";
type ServicePoint={lat:number;lng:number;label:string;slot?:string;workerId?:string};

export interface NearbyWorker {
  id: string; name: string; initials: string; trade: string; tradeIcon: string;
  rating: number; jobs: number; dist: number; price: number; color: string;
  verified: boolean; online: boolean; eta: number; lat: number; lng: number;
  experience: string; KaizyScore: number; phone?: string;
}

export interface BookingState {
  servicePoint?:ServicePoint;
  expiresAt?:number;
  error?:string;
  status: "idle" | "searching" | "matching" | "matched" | "accepted" | "en_route" | 
          "arrived" | "working" | "completed" | "reviewing" | "paid";
  selectedCategory: string;
  selectedProblem: string;
  nearbyWorkers: NearbyWorker[];
  matchedWorkers: NearbyWorker[];
  selectedWorker: NearbyWorker | null;
  pricing: PricingBreakdown | null;
  otp: string;
  eta: number;
  workerLocation: { lat: number; lng: number };
  userLocation: { lat: number; lng: number };
  bookingId: string | null;
  jobId: string | null;
  messages: ChatMessage[];
}

export interface PricingBreakdown {
  base: number; distanceFee: number; urgencyMultiplier: number;
  peakMultiplier: number; total: number; platformFee: number;
  insurance: number; grandTotal: number; workerPayout: number;
}

export interface ChatMessage {
  id: string; sender: "user" | "worker" | "system"; text: string;
  timestamp: number; read: boolean;
}

interface BookingCtx {
  state: BookingState;
  startSearch: (category: string, problem: string, point:ServicePoint) => void;
  selectWorker: (worker: NearbyWorker) => void;
  confirmBooking: () => void;
  cancelBooking: () => void;
  resetBooking: () => void;
  calculatePricing: (base: number, distance: number, urgency: "normal" | "now" | "sos") => PricingBreakdown;
}

const defaultState: BookingState = {
  status: "idle", selectedCategory: "", selectedProblem: "",
  nearbyWorkers: [], matchedWorkers: [], selectedWorker: null,
  pricing: null, otp: "", eta: 0,
  workerLocation: { lat: 0, lng: 0 },
  userLocation: { lat: 0, lng: 0 },
  bookingId: null, jobId: null, messages: [],
};

const BookingContext = createContext<BookingCtx>({} as BookingCtx);

const TRADE_API_MAP: Record<string, string> = {
  "Electrician": "electrician", "Plumber": "plumber", "Mechanic": "mechanic",
  "AC Repair": "ac_repair", "Carpenter": "carpenter", "Painter": "painter",
  "Mason": "mason", "Puncture": "mechanic", "All": "",
};
const TRADE_COLORS: Record<string, string> = {
  electrician: "#FF6B00", plumber: "#3B82F6", mechanic: "#8B5CF6",
  ac_repair: "#06B6D4", carpenter: "#F59E0B", painter: "#10B981", mason: "#6366F1",
};
const TRADE_ICONS: Record<string, string> = {
  electrician: "⚡", plumber: "🔧", mechanic: "🚗",
  ac_repair: "❄️", carpenter: "🪚", painter: "🎨", mason: "⚒️",
};
const BASE_RATES: Record<string, number> = {
  "Electrician": 400, "Plumber": 350, "Mechanic": 500, "AC Repair": 600,
  "Carpenter": 400, "Painter": 300, "Mason": 450, "Puncture": 150,
};

// ── Helper: Get user ID from local auth storage ──
function getUserId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = localStorage.getItem('kaizy_user_id');
    if (stored) return stored;
  } catch {}
  return null;
}

export function BookingProvider({ children }: { children: ReactNode }) {
  const [state,setState]=useState<BookingState>(defaultState);
  const generation=useRef(0);
  const sending=useRef(false);
  useEffect(()=>{
    try {
      const saved=JSON.parse(sessionStorage.getItem("kaizy_booking_state") || "null");
      if(saved?.status==="matched" && saved.jobId && saved.expiresAt && window.location.pathname==="/booking") setState(saved);
    } catch {}
  },[]);
  useEffect(()=>{
    if(state.status!=="matched" || !state.jobId) return;
    try {sessionStorage.setItem("kaizy_booking_state",JSON.stringify(state));} catch {}
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    async function check(){
      try {
        const response=await fetch("/api/bookings/status?jobId="+encodeURIComponent(state.jobId!),{signal:controller.signal,cache:"no-store"});
        const {success,data}=await response.json();
        if(controller.signal.aborted) return;
        if(success && data?.id && ["accepted","en_route","arrived","in_progress","completed"].includes(data.status)){
          try {sessionStorage.removeItem("kaizy_booking_state");} catch {}
          setState(defaultState);
          if(window.location.pathname==="/booking") window.location.replace("/tracking?bookingId="+encodeURIComponent(data.id));
          return;
        }
        if(response.status===401 || response.status===403 || response.status===404 ||
            (success && (Date.now()>(state.expiresAt || 0) || ["cancelled","expired","no_workers"].includes(data?.status)))){
          try {sessionStorage.removeItem("kaizy_booking_state");} catch {}
          setState({...defaultState,error:"Request no longer pending. Check My bookings before trying again."});
          return;
        }
      } catch {}
      if(!controller.signal.aborted) timer=setTimeout(check,4000);
    }
    check();
    return ()=>{controller.abort();clearTimeout(timer);};
  },[state]);

  // ── PRICING ──
  const calculatePricing = useCallback((base: number, distance: number, urgency: "normal" | "now" | "sos"): PricingBreakdown => {
    const distanceFee = Math.round(distance * 10);
    const urgencyMultiplier = urgency === "sos" ? 1.5 : 1.0;
    const peakMultiplier = 1.0;
    const subtotal = Math.round((base + distanceFee) * urgencyMultiplier);
    const platformFee = 0;
    const insurance = 0;
    const grandTotal = subtotal;
    const workerPayout = Math.round(subtotal * 0.90);
    return { base, distanceFee, urgencyMultiplier, peakMultiplier, total: subtotal, platformFee, insurance, grandTotal, workerPayout };
  }, []);

  // ── SEARCH: Fetch REAL workers from Supabase via API ──
  const startSearch = useCallback(async (category:string,problem:string,point:ServicePoint)=>{
    const token=++generation.current;
    setState({...defaultState,status:"searching",selectedCategory:category,selectedProblem:problem,servicePoint:point});
    try {
      if(!point || !Number.isFinite(point.lat) || !Number.isFinite(point.lng)) throw Error();
      const {lat,lng}=point;
      const trade=TRADE_API_MAP[category] ?? category.toLowerCase();
      const query=new URLSearchParams({trade,lat:String(lat),lng:String(lng),radius:"10",limit:"20"});
      const res=await fetch("/api/workers/nearby?"+query);
      const json=await res.json();
      if(token!==generation.current) return;
      if(!res.ok || !json.success) throw Error();
      if(point.workerId) json.data.workers=json.data.workers.filter((w:NearbyWorker)=>w.id===point.workerId);
      if (json.success && json.data?.workers?.length > 0) {
        const matched: NearbyWorker[] = json.data.workers.map((w: Record<string, unknown>) => ({
          id: w.id as string,
          name: w.name as string,
          initials: ((w.name as string)?.[0] || "?"),
          trade: w.trade as string,
          tradeIcon: TRADE_ICONS[(w.trade as string)] || "🔧",
          rating: Number(w.rating),
          jobs: Number(w.totalJobs),
          dist: Number(w.distance),
          price: Number(w.rate),
          color: TRADE_COLORS[(w.trade as string)] || "#FF6B00",
          verified: Boolean(w.verified),
          online: true,
          eta: Number(w.eta),
          lat: Number(w.lat),
          lng: Number(w.lng),
          experience: w.experience ? `${w.experience}yr` : "",
          KaizyScore: Number(w.kaizyScore)||0,
        }));

        setState(prev => ({
          ...prev, status: "matching",
          userLocation:{lat,lng},nearbyWorkers: matched, matchedWorkers: matched.slice(0, 5),
        }));
      } else {
        setState(prev => ({ ...prev, status: "matching", matchedWorkers: [], nearbyWorkers: [] }));
      }
    } catch (e) {
      if(token===generation.current) setState({...defaultState,error:"Could not load workers. Verify your address and retry."});
    }
  }, []);

  // ── SELECT WORKER ──
  const selectWorker = useCallback((worker: NearbyWorker) => {
    const pricing = calculatePricing(
      Number(worker.price) || BASE_RATES[worker.trade] || 400,
      worker.dist, "normal"
    );
    setState(prev => ({ ...prev, selectedWorker: worker, pricing }));
  }, [calculatePricing]);

  const confirmBooking=useCallback(async ()=>{
    const point=state.servicePoint;
    const worker=state.selectedWorker;
    if(sending.current || !worker || !point) return;
    sending.current=true;
    setState(prev=>({...prev,status:"searching",error:undefined}));
    try {
      const response=await fetch("/api/jobs/create",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({trade:worker.trade,workerId:worker.id,
          problemType:state.selectedProblem.toLowerCase().replace(/\s+/g,"_"),lat:point.lat,lng:point.lng,
          address:point.label,description:state.selectedCategory+" · "+state.selectedProblem,
          isEmergency:false,scheduledFor:point.slot})
      });
      const json=await response.json();
      if(!response.ok || !json.success || !json.data?.jobId || !(json.data.workersNotified>0)){
        setState({...defaultState,error:json.error || json.data?.message || "Request unavailable. Please retry."});
        return;
      }
      const jobId=json.data.jobId;
      try {
        sessionStorage.setItem("kaizy_active_job",JSON.stringify({jobId,trade:worker.trade,problem:state.selectedProblem,pricing:state.pricing}));
        sessionStorage.setItem("kaizy_booking_location",JSON.stringify({...point,address:point.label}));
        sessionStorage.setItem("kaizy_booked_worker",JSON.stringify(worker));
      } catch {}
      setState(prev=>({...prev,status:"matched",jobId,expiresAt:Date.parse(json.data.expiresAt)||Date.now()+45000}));
    } catch {
      setState({...defaultState,error:"Unable to confirm. Check My bookings before retrying."});
    } finally {sending.current=false;}
  },[state]);

  const cancelBooking=useCallback(async ()=>{
    generation.current++;
    if(state.jobId){
      try {
        const response=await fetch("/api/bookings/cancel",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({jobId:state.jobId})});
        if(!response.ok || !(await response.json()).success) throw Error();
      } catch {
        setState(prev=>({...prev,error:"Cancellation not confirmed. Check My bookings."}));
        return;
      }
    }
    try {sessionStorage.removeItem("kaizy_booking_state");} catch {}
    setState(defaultState);
  },[state.jobId]);

  return <BookingContext.Provider value={{state,startSearch,selectWorker,confirmBooking,cancelBooking,resetBooking:cancelBooking,calculatePricing}}>
    {children}
  </BookingContext.Provider>;
}

export const useBooking = () => useContext(BookingContext);
