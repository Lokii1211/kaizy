"use client";
import {Suspense,useEffect,useState} from "react";
import {useRouter,useSearchParams} from "next/navigation";
import Link from "next/link";
import {Siren} from "lucide-react";

function Search(){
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
        if(["cancelled","expired","no_workers"].includes(data.status)){setDone(true);setNotice("Search ended · "+data.status.replaceAll("_"," "));return;}
        setLeft(Math.max(0,Math.ceil((Date.parse(data.expires_at)-Date.now())/1000))||0);
      }catch{if(active)setNotice("Could not check this request. Retrying…");}
      if(active)timer=setTimeout(refresh,2500);
    }
    refresh();
    return ()=>{active=false;clearTimeout(timer);};
  },[id,done,router]);
  async function act(expand:boolean){
    setBusy(true);setNotice("");
    try{
      const res=await fetch(expand?"/api/dispatch/expand":"/api/bookings/cancel",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({jobId:id})});
      const result=await res.json();
      if(!result.success)throw Error();
      if(!expand){setDone(true);setNotice("Request cancelled.");}
      else{setExpanded(true);setNotice(result.newlyNotified?"More workers alerted.":"No additional workers available.");}
    }catch{setNotice("Could not confirm the change. Check My bookings.");}finally{setBusy(false);}
  }
  return <div className="p-6 pt-16 space-y-6 text-center" style={{color:"var(--text-1)"}}>
    <Siren className="mx-auto text-orange-500" size={56}/>
    <h1 className="font-black text-2xl">{!id?"Request missing":done?"Search ended":left===0?"No acceptance yet":"Waiting for a worker"}</h1>
    <p role="status">{notice}</p>
    {id&&!done&&<>
      {left!==null && left>0 && <p className="text-4xl font-bold">{left}s</p>}
      {left===0 && !expanded && <button disabled={busy} className="w-full p-4 bg-orange-500 text-black font-bold rounded-xl" onClick={()=>act(true)}>Check for newly available workers within 15 km</button>}
      <button disabled={busy} className="w-full p-3 border rounded-xl" onClick={()=>act(false)}>Cancel request</button>
    </>}
    <Link href="/my-bookings" className="block underline">My bookings</Link>
  </div>;
}
export default function Page(){return <Suspense fallback={<p>Checking request…</p>}><Search/></Suspense>;}
