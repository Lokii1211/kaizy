"use client";
import {useState,useEffect,useRef} from "react";
import {useRouter} from "next/navigation";
import Link from "next/link";
import {useI18n} from "@/components/I18nProvider";
import {useAuth} from "@/stores/AuthStore";
import LoadingShell from "@/components/LoadingShell";
import {ArrowLeft,MapPin,Siren,LocateFixed,Zap,Droplets,Car,KeyRound,Snowflake,CircleDot} from "lucide-react";

const categories=[
 {key:"power_failure",trade:"electrician",en:"Power failure",ta:"மின் கோளாறு",icon:Zap},
 {key:"pipe_burst",trade:"plumber",en:"Pipe burst",ta:"குழாய் உடைப்பு",icon:Droplets},
 {key:"vehicle_breakdown",trade:"mechanic",en:"Vehicle breakdown",ta:"வாகனப் பழுது",icon:Car},
 {key:"tyre_puncture",trade:"mechanic",en:"Tyre puncture",ta:"டயர் பஞ்சர்",icon:CircleDot},
 {key:"ac_emergency",trade:"ac_repair",en:"AC repair",ta:"ஏசி கோளாறு",icon:Snowflake},
 {key:"lock_broken",trade:"locksmith",en:"Door lockout",ta:"பூட்டுப் பிரச்சனை",icon:KeyRound}
] as const;
type Position={lat:number;lng:number;accuracy:number;capturedAt:number};
export default function HirerSosPage(){
 const {locale}=useI18n(),l=(en:string,ta:string)=>locale==="ta"?ta:en;
 const router=useRouter(),{user,loading:authLoading}=useAuth();
 const [selected,setSelected]=useState<(typeof categories)[number]>(categories[0]);
 const [position,setPosition]=useState<Position|null>(null),[address,setAddress]=useState("");
 const [detecting,setDetecting]=useState(false),[gpsError,setGpsError]=useState(false);
 const [estimate,setEstimate]=useState<number|null>(null),[availability,setAvailability]=useState<"idle"|"loading"|"none"|"ready"|"error">("idle");
 const [busy,setBusy]=useState(false),[error,setError]=useState(false);
 const [saved,setSaved]=useState<string|null>(null),[checking,setChecking]=useState(true);
 const submitting=useRef(false),gpsLock=useRef(false);
 const storageKey=user?"kaizy_sos_request_"+user.id:"";
 useEffect(()=>{
  if(authLoading)return;
  if(!user){router.replace("/login?redirect=%2Fhirer%2Fsos");return;}
  if(user.user_type!=="hirer"){router.replace("/dashboard/worker");return;}
  try{setSaved(localStorage.getItem(storageKey));}catch{}setChecking(false);
 },[authLoading,user,storageKey,router]);
 useEffect(()=>{
  if(!position)return;
  const controller=new AbortController();
  setAvailability("loading");setEstimate(null);
  fetch(`/api/workers/nearby?trade=${selected.trade}&lat=${position.lat.toFixed(2)}&lng=${position.lng.toFixed(2)}&radius=15&limit=1`,{signal:controller.signal,cache:"no-store"}).then(async r=>{
   const j=await r.json();if(!r.ok||!j.success)throw Error();if(controller.signal.aborted)return;
   const eta=j.data?.workers?.[0]?.eta;
   if(typeof eta==="number"&&Number.isFinite(eta)&&eta>=0){setEstimate(eta);setAvailability("ready");}else setAvailability("none");
  }).catch(()=>{if(!controller.signal.aborted)setAvailability("error");});
  return()=>controller.abort();
 },[position,selected.trade]);
 function locate(){
  if(gpsLock.current)return;gpsLock.current=true;setDetecting(true);setPosition(null);setGpsError(false);
  const fail=()=>{gpsLock.current=false;setDetecting(false);setGpsError(true);};
  if(!navigator.geolocation){fail();return;}
  navigator.geolocation.getCurrentPosition(p=>{
   gpsLock.current=false;setDetecting(false);
   if(!Number.isFinite(p.coords.latitude)||!Number.isFinite(p.coords.longitude)){setGpsError(true);return;}
   setPosition({lat:p.coords.latitude,lng:p.coords.longitude,accuracy:p.coords.accuracy,capturedAt:p.timestamp});
  },fail,{enableHighAccuracy:true,timeout:15000,maximumAge:0});
 }
 async function dispatch(){
  if(!position||!address.trim()||!user||submitting.current)return;
  if(!Number.isFinite(position.accuracy)||position.accuracy>200||Date.now()-position.capturedAt>120000){setPosition(null);setGpsError(true);return;}
  submitting.current=true;setBusy(true);setError(false);
  const requestId=saved||crypto.randomUUID();setSaved(requestId);try{localStorage.setItem(storageKey,requestId);}catch{}
  try{
   const res=await fetch("/api/dispatch/sos",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({requestId,lat:position.lat,lng:position.lng,address:address.trim(),problemType:selected.key,trade:selected.trade}),signal:AbortSignal.timeout(20000)});
   const result=await res.json();if(!res.ok||!result.success||!result.jobId)throw Error();
   router.replace("/hirer/sos/searching?jobId="+encodeURIComponent(result.jobId));
  }catch{setError(true);}
  finally{submitting.current=false;setBusy(false);}
 }
 if(authLoading||checking||!user||user.user_type!=="hirer")return <LoadingShell/>;
 return <section className="kaizy-workspace ksos p-4 sm:p-6 space-y-5" style={{color:"var(--text-1)"}}>
  <Link href="/dashboard/hirer" className="flex min-h-11 items-center gap-2 font-bold"><ArrowLeft size={20}/>{l("Home","முகப்பு")}</Link>
  <div className="ksos-head"><Siren size={35}/><div><h1>{l("Urgent repair help","அவசர பழுதுபார்ப்பு உதவி")}</h1><p>{l("Request help from available nearby workers.","அருகிலுள்ள பணியாளர்களிடம் உதவி கோருங்கள்.")}</p></div></div>
  <aside className="khistory-notice"><p>{l("Kaizy SOS is for urgent repairs, not emergency services. For immediate danger, call 112.","Kaizy SOS அவசர பழுதுபார்ப்புக்கு மட்டும். உடனடி ஆபத்தில் 112 அழைக்கவும்.")}</p><a className="font-bold underline" href="tel:112">{l("Call 112","112 அழைக்கவும்")}</a></aside>
  {saved&&<div className="khistory-card"><h2 className="font-bold">{l("Previous SOS request","முந்தைய SOS கோரிக்கை")}</h2><p className="text-sm">{l("Check the previous request before sending another one. Retries use the same request ID.","மற்றொரு கோரிக்கைக்கு முன் முந்தைய கோரிக்கையைச் சரிபார்க்கவும்.")}</p><Link href={"/hirer/sos/searching?jobId="+encodeURIComponent(saved)} className="khistory-primary">{l("Check request","கோரிக்கையை சரிபார்க்கவும்")}</Link></div>}
  <article className="khistory-card"><h2 className="font-bold flex gap-2 items-center"><MapPin size={20}/>{l("Service location","சேவை இடம்")}</h2><button onClick={locate} disabled={detecting||busy} className="khistory-secondary"><LocateFixed size={19}/>{detecting?l("Getting GPS…","இருப்பிடம் தேடுகிறது…"):position?l("Refresh GPS","இருப்பிடத்தை புதுப்பி"):l("Use current location","தற்போதைய இருப்பிடம்")}</button>
   {gpsError&&<p role="alert" className="text-sm">{l("GPS unavailable, too old or inaccurate. Refresh outdoors and retry.","இருப்பிடம் கிடைக்கவில்லை அல்லது துல்லியம் குறைவு. மீண்டும் முயலவும்.")}</p>}{position&&<p role="status" className="text-sm">{l("GPS captured","இருப்பிடம் பெறப்பட்டது")}{Number.isFinite(position.accuracy)?l(` · accuracy ±${Math.round(position.accuracy)} m`,` · துல்லியம் ±${Math.round(position.accuracy)} மீ`):""}</p>}
   <label className="text-sm font-bold" htmlFor="sos-address">{l("Address / landmark","முகவரி / அடையாளம்")}</label><textarea id="sos-address" rows={2} maxLength={500} value={address} onChange={e=>setAddress(e.target.value)} placeholder={l("Street, building or nearby landmark","தெரு, கட்டிடம் அல்லது அருகிலுள்ள அடையாளம்")} disabled={busy} className="ksos-input"/>
  </article>
  <div><h2 className="font-bold mb-3">{l("Choose the problem","பிரச்சனையைத் தேர்வு செய்க")}</h2><div className="ksos-categories">{categories.map(cat=>{const Icon=cat.icon;return <button key={cat.key} aria-pressed={cat.key===selected.key} onClick={()=>setSelected(cat)} disabled={busy}><Icon size={25}/><span>{l(cat.en,cat.ta)}</span></button>})}</div></div>
  {position&&<p role="status" className="text-sm">{availability==="loading"?l("Checking nearby availability…","அருகிலுள்ள பணியாளர்களை தேடுகிறது…"):availability==="ready"?l(`Estimated travel time around ${estimate} min · not guaranteed`,`மதிப்பிடப்பட்ட பயண நேரம் சுமார் ${estimate} நிமிடம்`):availability==="none"?l("No availability found yet. Dispatch can check again.","பணியாளர் கிடைக்கவில்லை. மீண்டும் தேடலாம்."):availability==="error"?l("Availability check unavailable.","கிடைக்கும் நிலை தெரியவில்லை."):""}</p>}
  {error&&<div className="khistory-notice" role="alert">{l("Dispatch not confirmed. Check the request or retry with the same ID; no need to create another.","கோரிக்கை உறுதியாகவில்லை. அதே கோரிக்கையை சரிபார்க்கவும் அல்லது மீண்டும் முயலவும்.")}</div>}
  <button className="ksos-dispatch" onClick={dispatch} disabled={!position||!address.trim()||busy}>{busy?l("Submitting request…","கோரிக்கை அனுப்புகிறது…"):saved?l("Retry same request","அதே கோரிக்கையை மீண்டும் அனுப்பு"):l("Find urgent repair help","அவசர உதவி தேடு")}</button>
 </section>;
}
