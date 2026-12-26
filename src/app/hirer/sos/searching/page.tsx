"use client";
import {Suspense,useEffect,useState} from "react";
import {useRouter,useSearchParams} from "next/navigation";
import Link from "next/link";
import {Siren} from "lucide-react";
import {useI18n} from "@/components/I18nProvider";

function Search(){
  const {locale}=useI18n();
  const l=(en:string,ta:string)=>locale==="ta"?ta:en;
  const id=useSearchParams().get("jobId");
  const router=useRouter();
  const [left,setLeft]=useState<number|null>(null);
  const [notice,setNotice]=useState("");
  const [done,setDone]=useState(false);
  const [busy,setBusy]=useState(false);
  const [expanded,setExpanded]=useState(false);
  useEffect(()=>{
    if(!id || done)return;
    let active=true;
    let timer:ReturnType<typeof setTimeout>;
    async function refresh(){
      try{
        const res=await fetch("/api/bookings/status?jobId="+encodeURIComponent(id!),{cache:"no-store"});
        const {success,data}=await res.json();
        if(!active)return;
        if(!res.ok || !success)throw Error();
        if(data.id && data.status!=="cancelled"){router.replace("/tracking?bookingId="+encodeURIComponent(data.id));return;}
        if(["cancelled","expired","no_workers"].includes(data.status)){setDone(true);setNotice(l("Search ended","தேடல் முடிந்தது"));return;}
        const expiry=Date.parse(data.expires_at);
        setLeft(Number.isFinite(expiry)?Math.max(0,Math.ceil((expiry-Date.now())/1000)):null);
        setNotice(old=>old==="Could not check this request. Retrying…"?"":old);
      }catch{if(active)setNotice("Could not check this request. Retrying…");}
      if(active)timer=setTimeout(refresh,2500);
    }
    refresh();
    return ()=>{active=false;clearTimeout(timer);};
  },[id,done,router,locale]);
  async function act(expand:boolean){
    setBusy(true);setNotice("");
    try{
      const res=await fetch(expand?"/api/dispatch/expand":"/api/bookings/cancel",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({jobId:id})});
      const result=await res.json();
      if(!result.success)throw Error();
      if(!expand){setDone(true);setNotice("Request cancelled.");}
      else{setExpanded(true);if(result.expiresAt)setLeft(Math.max(0,Math.ceil((Date.parse(result.expiresAt)-Date.now())/1000)));setNotice(result.newlyNotified?l("More workers alerted.","மேலும் பணியாளர்களுக்கு அறிவிக்கப்பட்டது."):l("No additional workers available.","கூடுதல் பணியாளர்கள் கிடைக்கவில்லை."));}
    }catch{setNotice("Could not confirm the change. Check My bookings.");}finally{setBusy(false);}
  }
  return <div className="kaizy-workspace p-6 pt-16 pb-28 space-y-6 text-center" style={{color:"var(--text-1)"}}>
    <Siren className="mx-auto text-orange-500" size={56}/>
    <h1 className="font-black text-2xl">{!id?l("Request missing","கோரிக்கை கிடைக்கவில்லை"):done?l("Search ended","தேடல் முடிந்தது"):left===0?l("No acceptance yet","இதுவரை யாரும் ஏற்கவில்லை"):l("Waiting for a worker","பணியாளரை எதிர்பார்க்கிறோம்")}</h1>
    <p role="status">{notice}</p>
    {id&&!done&&<>
      {left!==null && left>0 && <p className="text-4xl font-bold">{left}s</p>}
      {left===0 && !expanded && <button disabled={busy} className="w-full p-4 text-white font-bold rounded-xl" style={{background:"var(--gradient-cta)"}} onClick={()=>act(true)}>{l("Check again within 15 km","15 கி.மீ.க்குள் மீண்டும் தேடவும்")}</button>}
      <button disabled={busy} className="w-full p-3 border rounded-xl" onClick={()=>act(false)}>{l("Cancel request","கோரிக்கையை ரத்து செய்க")}</button>
    </>}
    <Link href="/my-bookings" className="block underline">{l("My bookings","எனது முன்பதிவுகள்")}</Link>
  </div>;
}
export default function Page(){return <Suspense fallback={<p>Checking request…</p>}><Search/></Suspense>;}
