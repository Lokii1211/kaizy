"use client";
import {Suspense,useEffect,useRef,useState} from "react";
import {useRouter,useSearchParams} from "next/navigation";
import Link from "next/link";
import {Siren,RefreshCw} from "lucide-react";
import {useI18n} from "@/components/I18nProvider";
import {useAuth} from "@/stores/AuthStore";
import LoadingShell from "@/components/LoadingShell";

function Search(){
 const {locale}=useI18n(),l=(en:string,ta:string)=>locale==="ta"?ta:en;
 const id=useSearchParams().get("jobId"),router=useRouter(),{user,loading}=useAuth();
 const [expires,setExpires]=useState<number|null>(null), [now,setNow]=useState(Date.now());
 const [state,setState]=useState<"checking"|"searching"|"ended"|"missing"|"forbidden">("checking");
 const [error,setError]=useState(false),[busy,setBusy]=useState(false),[expanded,setExpanded]=useState(false),[recheck,setRecheck]=useState(0),[notice,setNotice]=useState("");
 const lock=useRef(false);
 const key=user?"kaizy_sos_request_"+user.id:"";
 const clearSaved=()=>{try{if(localStorage.getItem(key)===id)localStorage.removeItem(key);}catch{}};
 useEffect(()=>{if(!loading&&!user)router.replace("/login?redirect="+encodeURIComponent("/hirer/sos/searching?jobId="+(id||"")));},[loading,user,router,id]);
 useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(t);},[]);
 useEffect(()=>{
  if(!id||!user||state==="ended"||state==="forbidden"||state==="missing")return;
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>,running=false,failures=0;
  async function poll(){
   if(controller.signal.aborted||running)return;clearTimeout(timer);if(!navigator.onLine){setError(true);return;}running=true;
   try{
    const res=await fetch("/api/bookings/status?jobId="+encodeURIComponent(id!),{cache:"no-store",signal:controller.signal});const result=await res.json();if(controller.signal.aborted)return;
    if(res.status===404){setState("missing");setError(false);return;}
    if([401,403].includes(res.status)){setState("forbidden");return;}
    if(!res.ok||!result.success)throw Error();
    const row=result.data;setError(false);failures=0;
    if(row.id&&row.status!=="cancelled"){clearSaved();router.replace("/tracking?bookingId="+encodeURIComponent(row.id));return;}
    if(["cancelled","expired","no_workers"].includes(row.status)){clearSaved();setState("ended");setNotice(row.status);return;}
    if(row.status!=="searching")throw Error();
    setState("searching");const time=Date.parse(row.expires_at);setExpires(Number.isFinite(time)?time:null);
   }catch{if(!controller.signal.aborted){setError(true);failures++;}}
   finally{running=false;if(!controller.signal.aborted)timer=setTimeout(poll,document.hidden?15000:Math.min(15000,2000*2**Math.min(3,failures)));}
  }
  const wake=()=>{if(!document.hidden)poll();};poll();window.addEventListener("online",wake);document.addEventListener("visibilitychange",wake);
  return()=>{controller.abort();clearTimeout(timer);window.removeEventListener("online",wake);document.removeEventListener("visibilitychange",wake);};
 },[id,user?.id,state,recheck,router]);
 const left=expires===null?null:Math.max(0,Math.ceil((expires-now)/1000));
 async function act(expand:boolean){
  if(lock.current||state!=="searching"||!id)return;lock.current=true;setBusy(true);setNotice("");
  try{
   const res=await fetch(expand?"/api/dispatch/expand":"/api/bookings/cancel",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({jobId:id}),signal:AbortSignal.timeout(15000)});const result=await res.json();
   if(!res.ok||!result.success)throw Error();
   if(!expand){clearSaved();setState("ended");setNotice("cancelled");}
   else{setExpanded(true);if(result.expiresAt)setExpires(Date.parse(result.expiresAt));setNotice(result.newlyNotified?"additional":"none");}
  }catch{setNotice("uncertain");}
  finally{lock.current=false;setBusy(false);setRecheck(n=>n+1);}
 }
 if(loading||!user)return <LoadingShell/>;
 return <section className="kaizy-workspace ksos p-5 space-y-5 text-center" style={{color:"var(--text-1)"}}>
  <Siren size={48} className="mx-auto text-red-500"/>
  <h1>{!id?l("Request missing","கோரிக்கை கிடைக்கவில்லை"):state==="ended"?l("Search ended","தேடல் முடிந்தது"):state==="missing"?l("Request not found","கோரிக்கை கிடைக்கவில்லை"):state==="forbidden"?l("Request unavailable","கோரிக்கை கிடைக்கவில்லை"):state==="checking"?l("Checking request…","கோரிக்கையை சரிபார்க்கிறது…"):left===0?l("No acceptance yet","இதுவரை யாரும் ஏற்கவில்லை"):l("Waiting for a worker","பணியாளரை எதிர்பார்க்கிறோம்")}</h1>
  {error&&<div className="khistory-notice" role="alert">{l("Connection interrupted. Checking again when online.","இணைப்பு துண்டிக்கப்பட்டது. மீண்டும் சரிபார்க்கப்படும்.")}<button className="khistory-secondary" onClick={()=>setRecheck(n=>n+1)}><RefreshCw size={16}/>{l("Retry","மீண்டும் முயலவும்")}</button></div>}
  {notice&&<p role="status">{notice==="cancelled"?l("Request cancelled.","கோரிக்கை ரத்து செய்யப்பட்டது."):notice==="no_workers"||notice==="none"?l("No additional available workers found.","கூடுதல் பணியாளர்கள் கிடைக்கவில்லை."):notice==="additional"?l("Additional job alerts created; delivery depends on worker devices.","கூடுதல் வேலை அறிவிப்புகள் உருவாக்கப்பட்டன."):notice==="uncertain"?l("Change not confirmed. Checking the current state.","மாற்றம் உறுதியாகவில்லை. தற்போதைய நிலையை சரிபார்க்கிறது."):l("Search ended.","தேடல் முடிந்தது.")}</p>}
  {state==="searching"&&<div className="khistory-card">
   {!error&&left!==null&&left>0&&<><p className="text-5xl font-black tabular-nums">{left}s</p><p>{l("Waiting for acceptance. Alerts are not a guaranteed response.","பணியாளர் ஏற்கும் வரை காத்திருக்கவும்.")}</p></>}
   {left===0&&!expanded&&<button disabled={busy||error} className="khistory-primary" onClick={()=>act(true)}>{l("Check for more workers","மேலும் பணியாளர்களை தேடு")}</button>}
   {left===0&&expanded&&<p>{l("Cancel this request to start another search.","புதிய தேடலுக்கு இதை ரத்து செய்யவும்.")}</p>}
   <button disabled={busy||error} className="khistory-secondary" onClick={()=>act(false)}>{l("Cancel request","கோரிக்கையை ரத்து செய்க")}</button>
  </div>}
  {(state==="ended"||state==="missing"||state==="forbidden"||!id)&&<Link href="/hirer/sos" className="khistory-primary">{state==="missing"?l("Retry same request","அதே கோரிக்கையை மீண்டும் முயலவும்"):l("Return to SOS","SOS திரும்பு")}</Link>}
  <Link href="/my-bookings" className="block min-h-11 underline">{l("My bookings","என் பதிவுகள்")}</Link>
  <p className="text-sm">{l("Immediate danger? Call 112.","உடனடி ஆபத்தா? 112 அழைக்கவும்.")} <a className="font-bold underline" href="tel:112">112</a></p>
 </section>;
}
export default function Page(){return <Suspense fallback={<LoadingShell/>}><Search/></Suspense>;}
