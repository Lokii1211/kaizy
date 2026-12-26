"use client";
import {useState,useEffect} from "react";
import Link from "next/link";
import {useI18n} from "@/components/I18nProvider";
import {ArrowLeft,Receipt,RefreshCw} from "lucide-react";
type Entry={id:string;job_id:string;date:string;job_amount:number;commission:number;status:string};
type Ledger={pending_amount:number;paid_amount:number;total_jobs:number;is_blocked:boolean;block_threshold:number;entries:Entry[]};
export default function CommissionPage(){
 const {locale}=useI18n();const t=(en:string,ta:string)=>locale==="ta"?ta:en;
 const [ledger,setLedger]=useState<Ledger|null>(null),[error,setError]=useState(false),[loading,setLoading]=useState(true),[version,reload]=useState(0);
 useEffect(()=>{let active=true;setLoading(true);setError(false);fetch("/api/workers/commission",{cache:"no-store"}).then(async r=>{const j=await r.json();if(!r.ok||!j.success)throw Error();if(active)setLedger(j.data);}).catch(()=>{if(active){setError(true);setLedger(null);}}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[version]);
 const money=(n:number)=>"₹"+n.toLocaleString("en-IN",{maximumFractionDigits:2});
 return <main className="kaizy-workspace p-5 pb-28 space-y-5">
   <header className="flex items-center justify-between gap-3"><Link href="/dashboard/worker" aria-label="Back"><ArrowLeft/></Link><h1 className="font-black">{t("Commission","கமிஷன்")}</h1><button aria-label={t("Refresh","புதுப்பி")} onClick={()=>reload(n=>n+1)} disabled={loading}><RefreshCw size={20}/></button></header>
   {loading?<div role="status" className="skeleton h-32 rounded-2xl"/>:error||!ledger?<div role="alert" className="rounded-2xl p-4 border"><p>{t("Ledger unavailable. Retry to check your balance.","கணக்கு விவரம் கிடைக்கவில்லை. மீண்டும் முயலவும்.")}</p><button className="underline" onClick={()=>reload(n=>n+1)}>{t("Retry","மீண்டும் முயலவும்")}</button></div>:<>
    <section className="rounded-3xl p-5 text-white" style={{background:"#092e25"}}>
      <p className="text-sm">{t("Recorded pending commission","நிலுவையில் உள்ள கமிஷன்")}</p><p className="text-4xl font-black my-3" style={{color:"#b9f66b"}}>{money(ledger.pending_amount)}</p>
      <div className="grid grid-cols-2 gap-3 text-sm"><div><p className="text-white/80">{t("Recorded paid","செலுத்தப்பட்டது")}</p><p className="font-bold text-xl">{money(ledger.paid_amount)}</p></div><div><p className="text-white/80">{t("Ledger entries","பதிவுகள்")}</p><p className="font-bold text-xl">{ledger.total_jobs}</p></div></div>
    </section>
    {ledger.is_blocked&&<p role="status" className="p-4 rounded-xl border" style={{color:"var(--danger)"}}>{t("New job requests are paused due to pending commission.","நிலுவை கமிஷனால் புதிய வேலை கோரிக்கைகள் நிறுத்தப்பட்டுள்ளன.")}</p>}
    {ledger.pending_amount>0&&<section className="rounded-2xl border p-4 space-y-2"><p className="font-bold">{t("Settlement","கட்டணம்")}</p><p className="text-sm">{t("Online commission settlement is not available yet. Contact support to resolve the recorded balance.","ஆன்லைன் கமிஷன் கட்டணம் தற்போது கிடைக்கவில்லை. நிலுவைத் தொகைக்கு ஆதரவை அணுகவும்.")}</p><Link className="block underline" href="/help">{t("Get help","உதவி பெறவும்")}</Link></section>}
    <h2 className="font-bold">{t("Recent entries","சமீபத்திய பதிவுகள்")}</h2>
    {!ledger.entries.length&&<div className="text-center rounded-2xl p-8" style={{background:"var(--bg-card)"}}><Receipt className="mx-auto mb-2"/><p>{t("No recorded commission entries","கமிஷன் பதிவுகள் இல்லை")}</p></div>}
    {ledger.entries.map(e=><div key={e.id} className="flex justify-between items-center p-4 rounded-2xl border" style={{background:"var(--bg-card)"}}><div><p className="font-bold">#{e.job_id.slice(0,8)}</p><p className="text-sm" style={{color:"var(--text-3)"}}>{e.date} · {money(e.job_amount)}</p></div><div className="text-right"><p className="font-bold">{money(e.commission)}</p><p className="text-xs">{e.status==="paid"?t("Paid","செலுத்தப்பட்டது"):t("Pending","நிலுவை")}</p></div></div>)}
   </>}
 </main>;
}
