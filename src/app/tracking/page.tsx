"use client";
import {useState,useEffect,useRef,Suspense} from "react";
import Link from "next/link";
import {useSearchParams,useRouter} from "next/navigation";
import {useTheme} from "@/stores/ThemeStore";
import {useAuth} from "@/stores/AuthStore";
import {useI18n} from "@/components/I18nProvider";
import {bookingDate,bookingStatusLabel,matchesBooking} from "@/lib/booking-view";
import {tamilTrades} from "@/lib/browse";
import {ArrowLeft,MapPin,Phone,MessageCircle,RefreshCw,CalendarDays,ShieldCheck} from "lucide-react";
import dynamic from "next/dynamic";
import LoadingShell from "@/components/LoadingShell";
const LiveMap=dynamic(()=>import("@/components/LiveMap"),{ssr:false});
type Point={lat:number;lng:number};
type Booking={id:string;status:string;worker_id:string|null;worker_name:string|null;worker_phone:string|null;scheduled_for:string|null;total_amount:number;payment_status:string;otp?:string;quote_approved_at?:string;worker_quote?:number;parts_cost?:number;worker_diagnosis?:string;quoted_amount?:number;job?:{latitude:number;longitude:number;address:string;trade:string}};
type Tracking={worker?:Point;destination?:Point;eta?:number;distanceKm?:number;updatedAt?:string};
function point(lat:unknown,lng:unknown):Point|null{
 if(lat==null||lng==null)return null;
 const a=Number(lat),b=Number(lng);return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a)<=90&&Math.abs(b)<=180?{lat:a,lng:b}:null;
}
function TrackingView({id}:{id:string}){
 const {locale}=useI18n(),l=(en:string,ta:string)=>locale==="ta"?ta:en;
 const {isDark}=useTheme();
 const [booking,setBooking]=useState<Booking|null>(null),[tracking,setTracking]=useState<Tracking|null>(null);
 const [failed,setFailed]=useState(false),[gpsFailed,setGpsFailed]=useState(false),[denied,setDenied]=useState(false);
 const [refresh,setRefresh]=useState(0),[busy,setBusy]=useState(false),[actionError,setActionError]=useState(false);
 const [clock,setClock]=useState(Date.now);
 const actionLock=useRef(false);
 useEffect(()=>{const timer=setInterval(()=>setClock(Date.now()),10000);return()=>clearInterval(timer);},[]);
 useEffect(()=>{
  const controller=new AbortController();let timer:ReturnType<typeof setTimeout>,running=false,failures=0;
  async function poll(){
   if(running||controller.signal.aborted)return;clearTimeout(timer);
   if(!navigator.onLine){setFailed(true);return;}
   running=true;
   try{
    const res=await fetch("/api/bookings/status?id="+encodeURIComponent(id),{signal:controller.signal,cache:"no-store"});
    const json=await res.json();if(controller.signal.aborted)return;
    if([401,403,404].includes(res.status)){setDenied(true);setBooking(null);setTracking(null);return;}
    if(!res.ok||!json.success||json.data?.id!==id)throw Error();
    const row=json.data as Booking;setBooking(row);setFailed(false);setDenied(false);failures=0;
    if(row.status==="en_route"||row.status==="arrived"){
     try{
      const track=await fetch("/api/tracking?bookingId="+encodeURIComponent(id),{signal:controller.signal,cache:"no-store"});
      const result=await track.json();
      if(controller.signal.aborted)return;
      if(!track.ok||!result.success||result.data?.worker?.id!==row.worker_id)throw Error();
      setTracking(result.data);setGpsFailed(false);
     }catch{if(!controller.signal.aborted){setTracking(null);setGpsFailed(true);}}
    }else{setTracking(null);setGpsFailed(false);}
   }catch{if(!controller.signal.aborted){setFailed(true);failures++;}}
   finally{running=false;if(!controller.signal.aborted)timer=setTimeout(poll,document.hidden?30000:Math.min(30000,5000*2**Math.min(failures,3)));}
  }
  const wake=()=>{if(!document.hidden)poll();};poll();window.addEventListener("online",wake);document.addEventListener("visibilitychange",wake);
  return()=>{controller.abort();clearTimeout(timer);window.removeEventListener("online",wake);document.removeEventListener("visibilitychange",wake);};
 },[id,refresh]);
 async function quote(action:"approve"|"reject"){
  if(!booking||booking.status!=="quote_sent"||failed||actionLock.current)return;
  actionLock.current=true;setBusy(true);setActionError(false);
  try{
   const res=await fetch("/api/bookings/quote",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({bookingId:id,action,amount:Number(booking.quoted_amount)}),signal:AbortSignal.timeout(15000)});
   const json=await res.json();if(!res.ok||!json.success)throw Error();
   setBooking(row=>row?{...row,status:json.data.status,total_amount:json.data.approvedAmount??row.total_amount}:row);
  }catch{setActionError(true);}
  finally{actionLock.current=false;setBusy(false);setRefresh(n=>n+1);}
 }
 const status=booking?.status||"",active=matchesBooking(status,"active"),closed=matchesBooking(status,"completed");
 const updated=Date.parse(tracking?.updatedAt||"");
 const fresh=Number.isFinite(updated)&&clock-updated>=-10000&&clock-updated<90000&&!failed&&!gpsFailed;
 const workerPos=fresh&&status==="en_route"?point(tracking?.worker?.lat,tracking?.worker?.lng):null;
 const dest=point(booking?.job?.latitude,booking?.job?.longitude);
 const showEta=workerPos&&typeof tracking?.eta==="number"&&Number.isFinite(tracking.eta)&&tracking.eta>=0;
 const quoteTotal=Number(booking?.quoted_amount||0),parts=Number(booking?.parts_cost||0);
 const trade=booking?.job?.trade||"";
 return <section className="kaizy-workspace ktrack p-4 sm:p-6 space-y-4" style={{color:"var(--text-1)"}}>
  <header className="flex items-center gap-3"><Link href="/my-bookings" className="khistory-refresh" aria-label={l("Back to bookings","பதிவுகளுக்கு திரும்பு")}><ArrowLeft size={20}/></Link><div className="flex-1 min-w-0"><h1>{l("Booking tracking","பதிவு கண்காணிப்பு")}</h1><p className="text-sm" style={{color:"var(--text-2)"}}>{booking?bookingStatusLabel(status,locale==="ta"):l("Checking booking…","பதிவை சரிபார்க்கிறது…")}</p></div><button className="khistory-refresh" aria-label={l("Refresh","புதுப்பி")} onClick={()=>setRefresh(n=>n+1)}><RefreshCw size={18}/></button></header>
  {failed&&<div className="khistory-notice" role="alert">{l("Could not refresh. Live location and actions are unavailable until reconnected.","புதுப்பிக்க முடியவில்லை. இணைப்பு கிடைத்ததும் நிலை புதுப்பிக்கப்படும்.")}<button className="underline" onClick={()=>setRefresh(n=>n+1)}>{l("Retry","மீண்டும் முயலவும்")}</button></div>}
  {denied?<div className="khistory-empty"><h2>{l("Booking unavailable","பதிவு கிடைக்கவில்லை")}</h2><Link href="/my-bookings" className="khistory-primary">{l("My bookings","என் பதிவுகள்")}</Link></div>:!booking&&!failed?<LoadingShell/>:booking&&<>
   {booking.scheduled_for&&<div className="khistory-card"><div className="flex items-center gap-2 font-bold"><CalendarDays size={20}/>{l("Scheduled visit","முன்பதிவு வருகை")}</div><p>{bookingDate(booking.scheduled_for,locale==="ta")}</p></div>}
   <article className="khistory-card"><div className="flex flex-wrap justify-between gap-2"><h2 className="font-bold text-lg">{booking.worker_name|| (booking.worker_id?l("Assigned worker","ஒதுக்கப்பட்ட பணியாளர்"):l("Worker not assigned","பணியாளர் ஒதுக்கப்படவில்லை"))}</h2><span className="khistory-status" data-state={closed?"complete":active?"active":"other"}>{bookingStatusLabel(status,locale==="ta")}</span></div><p className="capitalize text-sm">{locale==="ta"?tamilTrades[trade]||trade:trade.replaceAll("_"," ")}</p>{booking.job?.address&&<p className="flex gap-2 text-sm"><MapPin className="shrink-0" size={18}/>{booking.job.address}</p>}
   {(active||closed)&&booking.worker_id&&<div className="khistory-actions"><Link href={"/chat?bookingId="+encodeURIComponent(id)} className="khistory-secondary"><MessageCircle size={18}/>{l("Chat","உரையாடல்")}</Link>{active&&!failed&&booking.worker_phone&&<a className="khistory-secondary" href={"tel:"+booking.worker_phone}><Phone size={16}/>{l("Call worker","அழைக்கவும்")}</a>}</div>}</article>
   {active&&dest&&<div className="khistory-card"><h2 className="font-bold">{l("Service location","சேவை இடம்")}</h2><div className="ktrack-map"><LiveMap center={dest} userPos={dest} workerPos={workerPos} isDark={isDark} className="w-full h-full" zoom={14}/></div><p className="text-sm" role="status">{showEta?l(`Estimated arrival: ${tracking?.eta} min`,`மதிப்பிடப்பட்ட வருகை: ${tracking?.eta} நிமிடம்`):status==="en_route"?l("Live GPS is not current. Waiting for a worker location update.","நேரடி இருப்பிடத் தகவல் கிடைக்கவில்லை. புதுப்பிப்பை எதிர்பார்க்கிறது."):l("Worker location appears once travel begins.","பயணம் தொடங்கியதும் பணியாளர் இருப்பிடம் தெரியும்.")}</p>{showEta&&<p className="text-xs" style={{color:"var(--text-2)"}}>{l("GPS updated","இருப்பிடம் புதுப்பித்த நேரம்")}: {bookingDate(tracking?.updatedAt,locale==="ta")}</p>}</div>}
   {status==="quote_sent"&&quoteTotal>0&&<article className="khistory-card"><h2 className="font-bold text-lg">{l("Review the worker quote","விலை மதிப்பீட்டை சரிபார்க்கவும்")}</h2><p>{booking.worker_diagnosis}</p><div className="space-y-2 text-sm"><div className="flex justify-between"><span>{l("Labour","வேலை கட்டணம்")}</span><strong>₹{quoteTotal-parts}</strong></div><div className="flex justify-between"><span>{l("Materials","பொருட்கள்")}</span><strong>₹{parts}</strong></div><div className="flex justify-between border-t pt-2 font-bold"><span>{l("Total","மொத்தம்")}</span><span>₹{quoteTotal}</span></div></div>{actionError&&<p role="alert">{l("Quote update not confirmed. Refresh before retrying.","விலை மாற்றம் உறுதி செய்யப்படவில்லை.")}</p>}<div className="khistory-actions"><button className="khistory-secondary" disabled={busy||failed} onClick={()=>quote("reject")}>{l("Reject","நிராகரி")}</button><button className="khistory-primary" disabled={busy||failed} onClick={()=>quote("approve")}>{busy?l("Updating…","புதுப்பிக்கிறது…"):l("Approve quote","விலையை ஏற்கவும்")}</button></div></article>}
   {status==="arrived"&&booking.quote_approved_at&&booking.total_amount>0&&booking.otp&&!failed&&<article className="khistory-card"><div className="flex gap-2 items-center font-bold"><ShieldCheck size={20}/>{l("Job start code","வேலை தொடக்க குறியீடு")}</div><p className="text-3xl tracking-widest font-bold">{booking.otp}</p><p className="text-sm">{l("Share only with your assigned worker when ready to start.","வேலை தொடங்கத் தயாரானால் உங்கள் பணியாளரிடம் மட்டும் பகிரவும்.")}</p></article>}
   {status==="quote_rejected"&&<div className="khistory-notice">{l("Quote rejected. Check with the worker for the next step.","விலை நிராகரிக்கப்பட்டது. அடுத்த படிக்கு பணியாளருடன் பேசவும்.")}</div>}
   {closed&&<Link href={"/kaizypay?bookingId="+encodeURIComponent(id)} className="khistory-primary">{l("Payment details","கட்டண விவரம்")}{Number(booking.total_amount)>0?" · ₹"+Number(booking.total_amount).toLocaleString("en-IN"):""}</Link>}
  </>}
 </section>;
}
function Content(){
 const q=useSearchParams(),id=q.get("bookingId")||q.get("id"),{user,loading}=useAuth(),router=useRouter(),{locale}=useI18n();
 useEffect(()=>{if(!loading&&!user)router.replace("/login?redirect="+encodeURIComponent("/tracking?bookingId="+(id||"")));else if(user?.user_type==="worker")router.replace(id?"/active-job?bookingId="+encodeURIComponent(id):"/worker/my-jobs");},[loading,user,id,router]);
 if(loading||!user||user.user_type==="worker")return <LoadingShell/>;
 if(!id)return <section className="kaizy-workspace p-5 space-y-4"><h1>{locale==="ta"?"பதிவை தேர்வு செய்யவும்":"Choose a booking"}</h1><Link className="khistory-primary" href="/my-bookings">{locale==="ta"?"என் பதிவுகள்":"My bookings"}</Link></section>;
 return <TrackingView key={user.id+":"+id} id={id}/>;
}
export default function TrackingPage(){return <Suspense fallback={<LoadingShell/>}><Content/></Suspense>;}
