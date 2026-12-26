"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {ArrowLeft, CalendarDays, Clock, MessageCircle, RefreshCw, ChevronRight, ClipboardList} from "lucide-react";
import {useI18n} from "./I18nProvider";
import {useAuth} from "@/stores/AuthStore";
import {useRouter} from "next/navigation";
import {bookingAction,bookingDate,bookingStatusLabel,matchesBooking,type BookingFilter} from "@/lib/booking-view";
import {tamilTrades} from "@/lib/browse";

type Item={id:string;status:string;trade:string;description:string;scheduled_for:string|null;created_at:string;total_amount:number;payment_status:string;checkout_mode:string;worker_id:string|null;has_review:boolean};
export default function BookingHistory({worker=false}:{worker?:boolean}){
  const {locale}=useI18n();
  const t=(en:string,ta:string)=>locale==="ta"?ta:en;
  const {loading:authLoading,userType,user}=useAuth();const router=useRouter();
  const [rows,setRows]=useState<Item[]|null>(null);
  const [error,setError]=useState(false);
  const [filter,setFilter]=useState<BookingFilter>("all");
  const [retry,setRetry]=useState(0);
  const [refreshing,setRefreshing]=useState(true);
  useEffect(()=>{
    if(authLoading)return;
    if(!user){router.replace("/login");return;}
    if(worker!==(userType==="worker"))router.replace(userType==="worker"?"/worker/my-jobs":"/hirer/my-jobs");
  },[authLoading,user,userType,worker,router]);
  useEffect(()=>{
    if(!user?.id || worker!==(userType==="worker"))return;
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    async function refresh(){
      try{
        const res=await fetch("/api/bookings?limit=100",{cache:"no-store",signal:controller.signal});
        const data=await res.json();
        if(!res.ok || !data.success || !Array.isArray(data.data))throw Error();
        if(!controller.signal.aborted){setRows(data.data);setError(false);}
      }catch{if(!controller.signal.aborted)setError(true);}
      if(!controller.signal.aborted){setRefreshing(false);timer=setTimeout(refresh,document.hidden?60000:15000);}
    }
    setRefreshing(true);refresh();
    return ()=>{controller.abort();clearTimeout(timer);};
  },[retry,user?.id,userType,worker]);
  const visible=rows?.filter(r=>matchesBooking(r.status,filter));
  const filters:[BookingFilter,string][]=[["all",t("All","அனைத்தும்")],["active",t("Active","நடப்பில்")],["completed",t("Completed","முடிந்தவை")],["cancelled",t("Cancelled","ரத்து")]];
  const home=worker?"/dashboard/worker":"/dashboard/hirer";
  return <section className="kaizy-workspace khistory p-4 sm:p-6 pb-28 space-y-5" style={{color:"var(--text-1)"}}>
    <header className="flex items-center justify-between gap-3 flex-wrap">
      <Link href={home} className="flex items-center gap-2 min-h-11 font-semibold"><ArrowLeft size={19}/>{t("Home","முகப்பு")}</Link>
      <button disabled={refreshing} aria-label={t("Refresh bookings","பதிவுகளை புதுப்பிக்கவும்")} onClick={()=>setRetry(n=>n+1)} className="khistory-refresh"><RefreshCw size={18} className={refreshing?"animate-spin":""}/></button>
    </header>
    <div><h1 className="text-2xl font-black">{worker?t("My jobs","என் வேலைகள்"):t("My bookings","என் பதிவுகள்")}</h1>
      <p className="text-sm mt-1" style={{color:"var(--text-2)"}}>{t("Manage scheduled visits, active jobs and payment details.","முன்பதிவுகள், நடப்பு வேலைகள் மற்றும் கட்டண விவரங்கள்.")}</p></div>
    <div className="khistory-tabs" role="group" aria-label={t("Filter bookings","பதிவுகளை வடிகட்டவும்")}>{filters.map(([k,v])=>
      <button key={k} aria-pressed={filter===k} onClick={()=>setFilter(k)}>{v}{rows&&<span>{rows.filter(r=>matchesBooking(r.status,k)).length}</span>}</button>)}</div>
    {error&&<div role="alert" className="khistory-notice"><p>{rows?t("Could not refresh. Showing last loaded bookings.","புதுப்பிக்க முடியவில்லை. முந்தைய பதிவுகள் காட்டப்படுகின்றன."):t("Could not load bookings. Check your connection.","பதிவுகளை ஏற்ற முடியவில்லை. இணையத்தை சரிபார்க்கவும்.")}</p><button className="underline font-bold" onClick={()=>setRetry(n=>n+1)}>{t("Retry","மீண்டும் முயலவும்")}</button></div>}
    {!rows&&!error&&<div role="status" aria-label={t("Loading bookings","பதிவுகள் ஏற்றப்படுகின்றன")} className="space-y-3">{[1,2,3].map(k=><div key={k} className="skeleton rounded-2xl h-32"/>)}</div>}
    {rows&&!visible?.length&&!error&&<div className="khistory-empty"><ClipboardList size={36}/><h2 className="font-bold text-lg">{t("No bookings in this view","இந்தப் பிரிவில் பதிவுகள் இல்லை")}</h2>{filter!=="all"?<button onClick={()=>setFilter("all")} className="khistory-primary">{t("Show all","அனைத்தையும் காட்டு")}</button>:<Link className="khistory-primary" href={worker?home:"/booking"}>{worker?t("Go to dashboard","முகப்புக்குச் செல்லவும்"):t("Book a service","சேவை பதிவு செய்யவும்")}</Link>}</div>}
    <div className="khistory-grid">
    {visible?.map(row=>{
      const active=matchesBooking(row.status,"active"),closed=matchesBooking(row.status,"completed");
      const path=bookingAction(row.id,row.status,worker);
      const paid=["captured","released"].includes(row.payment_status);
      const trade=(locale==="ta"?(tamilTrades as Record<string,string>)[row.trade]:null)||row.trade.replaceAll("_"," ")||t("Service","சேவை");
      return <article key={row.id} className="khistory-card">
        <div className="flex items-start flex-wrap justify-between gap-2"><h2 className="font-bold capitalize text-base break-words min-w-0">{trade}</h2><span className="khistory-status" data-state={active?"active":closed?"complete":"other"}>{bookingStatusLabel(row.status,locale==="ta")}</span></div>
        {row.description&&<p className="text-sm break-words" style={{color:"var(--text-2)"}}>{row.description}</p>}
        <div className="flex items-start gap-2 text-sm" style={{color:"var(--text-2)"}}>{row.scheduled_for?<CalendarDays size={17} className="shrink-0 mt-0.5"/>:<Clock size={17} className="shrink-0 mt-0.5"/>}<span>{row.scheduled_for?t("Visit","வருகை"):t("Booked","பதிவு")}: {bookingDate(row.scheduled_for||row.created_at,locale==="ta")}</span></div>
        {Number(row.total_amount)>0&&<div className="flex items-center flex-wrap gap-2"><strong className="text-lg">₹{Number(row.total_amount).toLocaleString("en-IN")}</strong><span className="text-xs">{["test","dummy"].includes(row.checkout_mode)?t("Test payment","சோதனை கட்டணம்")+" · ":""}{paid?t("Paid","செலுத்தப்பட்டது"):row.payment_status==="refunded"?t("Refunded","திருப்பப்பட்டது"):matchesBooking(row.status,"cancelled")?t("Cancelled booking","ரத்து செய்யப்பட்ட பதிவு"):t("Payment pending","கட்டணம் நிலுவை")}</span></div>}
        <div className="khistory-actions">
          {active&&row.worker_id&&<Link className="khistory-secondary" href={"/chat?bookingId="+encodeURIComponent(row.id)}><MessageCircle size={17}/>{t("Chat","உரையாடல்")}</Link>}
          {path&&<Link className="khistory-primary" href={path}>{closed?t("Payment details","கட்டண விவரம்"):t("View job","வேலை விவரம்")}<ChevronRight size={17}/></Link>}
          {closed&&paid&&!row.has_review&&<Link className="khistory-secondary" href={worker?"/worker/review-hirer/"+encodeURIComponent(row.id):"/booking/review?bookingId="+encodeURIComponent(row.id)}>{t("Leave a review","மதிப்பீடு அளிக்கவும்")}</Link>}
        </div>
      </article>;
    })}
    </div>
  </section>;
}
