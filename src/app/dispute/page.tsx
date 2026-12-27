"use client";
import {useEffect,useRef,useState} from "react";
import Link from "next/link";
import {ArrowLeft,LifeBuoy} from "lucide-react";
import {useI18n} from "@/components/I18nProvider";
import {bookingDate,bookingStatusLabel} from "@/lib/booking-view";
type Booking={id:string;status:string;trade:string;created_at:string};
type Case={id:string;booking_id:string|null;category:string;description:string;status:string;response:string|null;created_at:string};
const categories=[["quality","Work quality","வேலையின் தரம்"],["incomplete","Incomplete work","முழுமையற்ற வேலை"],["noshow","Worker did not arrive","பணியாளர் வரவில்லை"],["overcharge","Overcharged","அதிக கட்டணம்"],["damage","Property damage","பொருள் சேதம்"],["other","Other booking issue","பிற பதிவு சிக்கல்"],["bug","App issue","செயலி சிக்கல்"]];
export default function Dispute(){
 const {locale}=useI18n(),t=(en:string,ta:string)=>locale==="ta"?ta:en;
 const [tab,setTab]=useState<"new"|"history">("new"),[bookings,setBookings]=useState<Booking[]>([]),[cases,setCases]=useState<Case[]>([]),[bookingId,setBookingId]=useState(""),[category,setCategory]=useState("quality"),[description,setDescription]=useState(""),[loading,setLoading]=useState(true),[pending,setPending]=useState(false),[error,setError]=useState(""),[saved,setSaved]=useState(""),[loadError,setLoadError]=useState(false),[bookingError,setBookingError]=useState(false),[offset,setOffset]=useState(0),[hasMore,setHasMore]=useState(false),[revision,setRevision]=useState(0);
 const request=useRef<{id:string;body:string}|null>(null),lock=useRef(false);
 useEffect(()=>{const c=new AbortController();setLoading(true);setLoadError(false);
  const url=tab==="new"?"/api/bookings?limit=100":"/api/support/cases?offset="+offset;
  fetch(url,{cache:"no-store",signal:c.signal}).then(async r=>{const j=await r.json();if(!r.ok||!j.success)throw Error();if(c.signal.aborted)return;
   if(tab==="new"){setBookings(j.data);setBookingError(false);}else{setCases(j.data.items);setHasMore(j.data.hasMore);}
  }).catch(()=>{if(!c.signal.aborted){setLoadError(true);if(tab==="new")setBookingError(true);}}).finally(()=>{if(!c.signal.aborted)setLoading(false);});return()=>c.abort();
 },[tab,offset,revision]);
 async function submit(){
  if(lock.current||description.trim().length<10||category!=="bug"&&!bookingId)return;
  lock.current=true;setPending(true);setError("");setSaved("");
  const body=JSON.stringify({bookingId:category==="bug"?null:bookingId,category,description:description.trim()});
  if(!request.current||request.current.body!==body)request.current={id:crypto.randomUUID(),body};
  try{const r=await fetch("/api/support/cases",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...JSON.parse(body),requestId:request.current.id}),signal:AbortSignal.timeout(15000)});const j=await r.json();if(!r.ok||!j.success)throw Error();
   setSaved(j.data.id);request.current=null;setDescription("");setTab("history");setOffset(0);setRevision(x=>x+1);
  }catch{setError(t("Submission not confirmed. Retry without changing the details.","புகார் பதிவு உறுதியாகவில்லை. விவரங்களை மாற்றாமல் மீண்டும் முயலவும்."));}
  finally{lock.current=false;setPending(false);}
 }
 return <section className="kaizy-workspace kops"><header className="ops-head"><div className="ops-brand"><LifeBuoy size={26}/><div><span>KAIZY / SUPPORT</span><h1>{t("Help & disputes","உதவி மற்றும் புகார்கள்")}</h1></div></div><Link className="khistory-refresh" href="/settings" aria-label={t("Back","திரும்பு")}><ArrowLeft size={20}/></Link></header>
 <nav className="ops-tabs"><button aria-pressed={tab==="new"} onClick={()=>{setTab("new");setSaved("");}}>{t("New case","புதிய புகார்")}</button><button aria-pressed={tab==="history"} onClick={()=>{setTab("history");setOffset(0);}}>{t("My cases","என் புகார்கள்")}</button></nav>
 {saved&&<div role="status" className="khistory-card">{t("Case submitted","புகார் பதிவு செய்யப்பட்டது")} · #{saved.slice(0,8)}</div>}
 {tab==="new"?<article className="khistory-card"><h2>{t("Tell us what happened","நடந்ததை விளக்கவும்")}</h2><p className="ops-muted">{t("A support case does not cancel a booking or initiate an automatic refund.","புகார் பதிவு செய்வதால் வேலை ரத்தாகாது; தானாகப் பணம் திருப்பப்படாது.")}</p>
 <label className="ops-filter">{t("Issue type","சிக்கல் வகை")}<select className="ops-input" value={category} onChange={e=>setCategory(e.target.value)}>{categories.map(([k,en,ta])=><option key={k} value={k}>{t(en,ta)}</option>)}</select></label>
 {category!=="bug"&&<label className="ops-filter">{t("Booking","பதிவு")}<select className="ops-input" value={bookingId} disabled={loading||bookingError} onChange={e=>setBookingId(e.target.value)}><option value="">{t("Select booking","பதிவை தேர்வு செய்க")}</option>{bookings.map(b=><option key={b.id} value={b.id}>{b.trade||"Booking"} · {bookingStatusLabel(b.status,locale==="ta")} · #{b.id.slice(0,8)}</option>)}</select>{!loading&&!bookings.length&&!bookingError&&<span>{t("No bookings yet. For app problems choose App issue.","பதிவுகள் இல்லை. செயலி சிக்கலைத் தேர்வுசெய்க.")}</span>}</label>}
 {loadError&&<div className="khistory-notice">{t("Booking list unavailable.","பதிவுகள் கிடைக்கவில்லை.")}<button onClick={()=>setRevision(x=>x+1)}>{t("Retry","மீண்டும் முயலவும்")}</button></div>}
 <label className="ops-filter">{t("Description","விவரம்")}<textarea className="ops-input" rows={5} value={description} maxLength={4000} onChange={e=>setDescription(e.target.value)} placeholder={t("Explain the issue in detail (do not include passwords, OTP or ID numbers).","சிக்கலை விளக்கவும். கடவுச்சொல் அல்லது அடையாள எண் வேண்டாம்.")}/></label>
 <p className="ops-muted">{t("Text reports only for now. Do not upload identity documents.","தற்போது உரை புகார்கள் மட்டும்.")}</p>{error&&<p role="alert">{error}</p>}<button className="khistory-primary" disabled={pending||description.trim().length<10||(category!=="bug"&&(!bookingId||bookingError))} onClick={submit}>{pending?t("Submitting…","பதிவாகிறது…"):t("Submit support case","புகார் பதிவு செய்க")}</button></article>:loading?<div role="status">{t("Loading cases…","புகார்கள் ஏற்றப்படுகின்றன…")}</div>:loadError?<div role="alert" className="khistory-notice">{t("Could not load cases","புகார்கள் கிடைக்கவில்லை")}<button onClick={()=>setRevision(x=>x+1)}>{t("Retry","மீண்டும் முயலவும்")}</button></div>:<>{cases.length?cases.map(c=><article key={c.id} className="khistory-card"><div className="ops-stat"><h2>{c.category.replaceAll("_"," ")}</h2><span className="ops-chip">{c.status.replaceAll("_"," ")}</span></div><p className="ops-muted">#{c.id.slice(0,8)} · {bookingDate(c.created_at,locale==="ta")}</p><p className="ops-wrap">{c.description}</p>{c.response&&<div className="khistory-notice ops-wrap">{t("Kaizy response","Kaizy பதில்")}: {c.response}</div>}</article>):<div className="khistory-empty">{t("No support cases yet","இதுவரை புகார்கள் இல்லை")}</div>}<div className="khistory-actions"><button className="khistory-secondary" disabled={offset===0} onClick={()=>setOffset(x=>Math.max(0,x-20))}>{t("Previous","முந்தைய")}</button><button className="khistory-secondary" disabled={!hasMore} onClick={()=>setOffset(x=>x+20)}>{t("Next","அடுத்து")}</button></div></>}
 </section>;
}
