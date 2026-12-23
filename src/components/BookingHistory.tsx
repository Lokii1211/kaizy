"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {useI18n} from "./I18nProvider";

type Item={id:string;status:string;trade:string;description:string;scheduled_for:string;created_at:string;total_amount:number;payment_status:string;checkout_mode:string};
export default function BookingHistory({worker=false}:{worker?:boolean}){
  const {locale}=useI18n();
  const t=(en:string,ta:string)=>locale==="ta"?ta:en;
  const [rows,setRows]=useState<Item[]|null>(null);
  const [error,setError]=useState(false);
  const [filter,setFilter]=useState("all");
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    async function refresh(){
      try{
        const res=await fetch("/api/bookings?limit=100",{cache:"no-store",signal:controller.signal});
        const data=await res.json();
        if(!res.ok || !data.success)throw Error();
        setRows(data.data);setError(false);
      }catch{if(!controller.signal.aborted)setError(true);}
      if(!controller.signal.aborted)timer=setTimeout(refresh,15000);
    }
    refresh();
    return ()=>{controller.abort();clearTimeout(timer);};
  },[retry]);
  const visible=rows?.filter(r=>filter==="all" || (filter==="active"?!["completed","confirmed","cancelled","refunded","paid"].includes(r.status):r.status===filter));
  return <section className="p-5 pb-28 space-y-4" style={{color:"var(--text-1)"}}>
    <Link href={worker?"/dashboard/worker":"/"} className="block py-3">← {t("Home","முகப்பு")}</Link>
    <h1 className="text-2xl font-black">{worker?t("My jobs","என் வேலைகள்"):t("My bookings","என் பதிவுகள்")}</h1>
    <div className="flex flex-wrap gap-2">{[["all",t("All","அனைத்தும்")],["active",t("Active","நடப்பில்")],["completed",t("Completed","முடிந்தவை")],["cancelled",t("Cancelled","ரத்து")]].map(([k,v])=>
      <button key={k} aria-pressed={filter===k} onClick={()=>setFilter(k)} className="p-3 text-sm rounded-xl border" style={filter===k?{background:"#ff802d",color:"#111"}:{}}>{v}</button>)}</div>
    {error?<button role="alert" className="underline" onClick={()=>setRetry(n=>n+1)}>{t("Could not refresh. Retry","மீண்டும் முயற்சி செய்")}</button>:!rows?<p>…</p>:!visible?.length?<p>{t("No bookings in this view.","பதிவுகள் இல்லை.")}</p>:null}
    {visible?.map(row=>{
      const closed=["completed","confirmed","paid"].includes(row.status);
      const path=closed?"/kaizypay":worker?"/active-job":"/tracking";
      return <article key={row.id} className="p-4 border rounded-2xl space-y-2">
        <div className="flex justify-between gap-2 font-bold capitalize"><span>{row.trade.replaceAll("_"," ")}</span><span>{row.status.replaceAll("_"," ")}</span></div>
        <p className="text-sm">{row.description}</p>
        <p className="text-sm">{new Date(row.scheduled_for||row.created_at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})} IST</p>
        {row.total_amount>0 && <p>₹{row.total_amount} · {row.checkout_mode==="test"?"Test · ":""}{row.payment_status || "pending"}</p>}
        {!closed && !["cancelled","refunded"].includes(row.status) && <Link className="block underline py-2" href={"/chat?bookingId="+encodeURIComponent(row.id)}>{t("Chat","உரையாடல்")}</Link>}
        {!["cancelled","refunded"].includes(row.status)&&<Link className="inline-block underline py-2 font-semibold" href={path+"?bookingId="+encodeURIComponent(row.id)}>{closed?t("Payment details","கட்டண விவரம்"):t("View job","வேலை விவரம்")} →</Link>}
      </article>;
    })}
  </section>;
}
