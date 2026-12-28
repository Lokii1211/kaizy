"use client";
import {useCallback,useEffect,useRef,useState,type ReactNode} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {ArrowLeft,Bell,CalendarClock,ChevronRight,Download,LifeBuoy,LogOut,MapPin,Settings2,ShieldCheck,Trash2,UserRound,Wallet} from "lucide-react";
import {useTheme} from "@/stores/ThemeStore";
import {useAuth} from "@/stores/AuthStore";
import {useI18n} from "@/components/I18nProvider";
import UserAvatar from "@/components/UserAvatar";
import LoadingShell from "@/components/LoadingShell";
import {formatPrice} from "@/lib/formatters";

type Price={id:string;problem_type:string;display_name:string;price_min:number;price_max:number};
type Worker={aadhaar_verified?:boolean;cert_verified?:boolean;upi_id?:string;availability_days?:string[];available_from?:string;available_to?:string;night_available?:boolean};
type Account={name:string;phone:string;email?:string;profile_photo?:string;user_type:string;trade?:string;worker_profile?:Worker|null};
const days=[["mon","Mon","திங்"],["tue","Tue","செவ்"],["wed","Wed","புத"],["thu","Thu","வியா"],["fri","Fri","வெள்"],["sat","Sat","சனி"],["sun","Sun","ஞாயி"]];
function Row({href,icon,title,detail}:{href:string;icon:ReactNode;title:string;detail?:string}){
 return <Link href={href} className="ks-row"><span className="ks-icon">{icon}</span><span className="ks-row-text"><strong>{title}</strong>{detail&&<small>{detail}</small>}</span><ChevronRight size={18}/></Link>;
}
async function request(path:string,method:string,body?:unknown){
 const r=await fetch(path,{method,cache:"no-store",...(body===undefined?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});
 const j=await r.json();if(!r.ok||!j.success)throw Error("Request failed");return j;
}
export default function SettingsPage(){
 const {preference,setPreference}=useTheme(),{locale,setLocale}=useI18n(),{user,loading:authLoading,logout,login}=useAuth(),router=useRouter();
 const t=(en:string,ta:string)=>locale==="ta"?ta:en;
 const [account,setAccount]=useState<Account|null>(null),[loadError,setLoadError]=useState(false),[admin,setAdmin]=useState(false);
 const [name,setName]=useState(""),[editing,setEditing]=useState(false),[upi,setUpi]=useState(""),[workDays,setWorkDays]=useState<string[]>([]),[from,setFrom]=useState("08:00"),[to,setTo]=useState("20:00"),[night,setNight]=useState(false);
 const [prices,setPrices]=useState<Price[]>([]),[priceState,setPriceState]=useState<"idle"|"loading"|"ready"|"error">("idle");
 const [busy,setBusy]=useState(""),[message,setMessage]=useState<{en:string;ta:string;error:boolean}|null>(null),[confirm,setConfirm]=useState("");
 const lock=useRef(false);
 const report=(en:string,ta:string,error=false)=>setMessage({en,ta,error});
 const fetchSettings=useCallback(async()=>{
  setLoadError(false);setAdmin(false);setAccount(null);
  try{
   const j=await request("/api/auth/me","GET"),a=j.data as Account,w=a.worker_profile;
   setAccount(a);setName(a.name||"");setUpi(w?.upi_id||"");setWorkDays(w?.availability_days||["mon","tue","wed","thu","fri","sat"]);setFrom(w?.available_from?.slice(0,5)||"08:00");setTo(w?.available_to?.slice(0,5)||"20:00");setNight(Boolean(w?.night_available));
   request("/api/admin/access","GET").then(j=>setAdmin(j.data?.admin===true)).catch(()=>setAdmin(false));
  }catch{setLoadError(true);}
 },[]);
 useEffect(()=>{if(authLoading)return;if(!user){router.replace("/login?redirect=%2Fsettings");return;}void fetchSettings();},[authLoading,user?.id,router,fetchSettings]);
 async function action(id:string,fn:()=>Promise<void>){
  if(lock.current)return;lock.current=true;setBusy(id);setMessage(null);
  try{await fn();}catch{report("Could not confirm the action. Please retry.","செயலை உறுதிசெய்ய முடியவில்லை. மீண்டும் முயலவும்.",true);}finally{lock.current=false;setBusy("");}
 }
 async function loadPrices(){
  setPriceState("loading");try{const j=await request("/api/pricing/market?trade="+encodeURIComponent(account?.trade||""),"GET");setPrices(Array.isArray(j.data)?j.data.slice(0,6):[]);setPriceState("ready");}catch{setPriceState("error");}
 }
 if(authLoading||(!account&&!loadError))return <LoadingShell/>;
 if(!account)return <section className="kaizy-workspace kops"><div className="khistory-notice" role="alert">{t("Could not load settings.","அமைப்புகளை ஏற்ற முடியவில்லை.")}<button className="khistory-primary" onClick={fetchSettings}>{t("Retry","மீண்டும் முயலவும்")}</button></div></section>;
 const worker=account.user_type==="worker",w=account.worker_profile;
 return <section className="kaizy-workspace kops ks-settings">
  <header className="ops-head"><div className="ops-brand"><Settings2 size={27}/><div><h1>{t("Settings","அமைப்புகள்")}</h1><p className="ops-muted">{t("Your Kaizy account","உங்கள் Kaizy கணக்கு")}</p></div></div><Link className="khistory-refresh" href={worker?"/dashboard/worker":"/dashboard/hirer"} aria-label={t("Back to dashboard","முகப்புக்குத் திரும்பு")}><ArrowLeft size={20}/></Link></header>
  {message&&<div className={message.error?"khistory-notice ks-feedback":"khistory-card ks-feedback"} role={message.error?"alert":"status"}>{t(message.en,message.ta)}</div>}
  <article className="ks-profile"><UserAvatar name={account.name} src={account.profile_photo||null} size={60}/><div className="ks-row-text"><h2>{account.name||t("Your account","உங்கள் கணக்கு")}</h2><p>{account.phone}</p>{account.email&&<p>{account.email}</p>}<span>{worker?t("Worker","பணியாளர்"):t("Customer","வாடிக்கையாளர்")}</span></div></article>
  <div className="ks-grid">
   <article className="khistory-card"><h2><UserRound size={19}/>{t("Account","கணக்கு")}</h2>
    {editing?<form className="ops-edit" onSubmit={e=>{e.preventDefault();void action("name",async()=>{await request("/api/auth/profile","POST",{name:name.trim()});setAccount({...account,name:name.trim()});if(user)login({...user,name:name.trim()});setEditing(false);report("Name saved.","பெயர் சேமிக்கப்பட்டது.");});}}><label className="ops-filter">{t("Full name","முழுப் பெயர்")}<input className="ops-input" required maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label><div className="khistory-actions"><button className="khistory-primary" disabled={!!busy||!name.trim()}>{t("Save","சேமி")}</button><button type="button" className="khistory-secondary" disabled={!!busy} onClick={()=>{setName(account.name);setEditing(false);}}>{t("Cancel","ரத்து செய்")}</button></div></form>:<button className="ks-row" onClick={()=>setEditing(true)}><span className="ks-icon"><UserRound size={18}/></span><span className="ks-row-text"><strong>{t("Edit display name","பெயரைத் திருத்து")}</strong><small>{t("Update the name shown in Kaizy","Kaizy-ல் காட்டப்படும் பெயரை மாற்று")}</small></span><ChevronRight size={18}/></button>}
    <Row href={worker?"/worker/profile":"/profile"} icon={<UserRound size={18}/>} title={t("My profile","என் சுயவிவரம்")} detail={t("View profile details","சுயவிவர விவரங்கள்")}/>
    {!worker&&<Row href="/saved-addresses" icon={<MapPin size={18}/>} title={t("Saved addresses","சேமித்த முகவரிகள்")}/>}
    <div className="ks-info"><ShieldCheck size={18}/><div><strong>{t("Verification","சரிபார்ப்பு")}</strong><p>{t("Phone OTP is not available yet.","மொபைல் OTP தற்போது இல்லை.")}</p>{worker&&<p>{w?.aadhaar_verified?t("Identity verified","அடையாளம் சரிபார்க்கப்பட்டது"):t("Identity verification pending","அடையாளச் சரிபார்ப்பு நிலுவை")} · {w?.cert_verified?t("Certificate verified","சான்றிதழ் சரிபார்க்கப்பட்டது"):t("Certificate pending","சான்றிதழ் நிலுவை")}</p>}</div></div>
   </article>
   <article className="khistory-card"><h2>{t("Appearance & language","தோற்றம் மற்றும் மொழி")}</h2>
    <span className="ops-muted">{t("Theme","தோற்றம்")}</span><div className="ks-choices">{([["light","Light","வெளிச்சம்"],["dark","Dark","இருள்"],["system","System","சாதனம்"]] as const).map(([key,en,ta])=><button key={key} aria-pressed={preference===key} onClick={()=>setPreference(key)}>{t(en,ta)}</button>)}</div>
    <span className="ops-muted">{t("App language","செயலி மொழி")}</span><div className="ks-choices">{(["en","ta"] as const).map(code=><button key={code} aria-pressed={locale===code} disabled={!!busy} onClick={()=>void action("language",async()=>{setLocale(code);try{await request("/api/auth/profile","POST",{language:code});}catch{report("Language changed on this device only.","இந்த சாதனத்தில் மட்டும் மொழி மாற்றப்பட்டது.",true);}})}>{code==="ta"?"தமிழ்":"English"}</button>)}</div>
   </article>
   <article className="khistory-card"><h2><Bell size={19}/>{t("Notifications","அறிவிப்புகள்")}</h2><Row href="/settings/notifications" icon={<Bell size={18}/>} title={t("Device & alerts","சாதனமும் அறிவிப்புகளும்")} detail={t("Test browser notifications and GPS accuracy","உலாவி அறிவிப்புகள் மற்றும் GPS துல்லியத்தை சோதிக்கவும்")}/><Row href="/notifications" icon={<Bell size={18}/>} title={t("Notification inbox","அறிவிப்பு பெட்டி")} detail={t("Booking and job updates","பதிவு மற்றும் வேலை அறிவிப்புகள்")}/>{worker&&<Row href="/dashboard/worker" icon={<Bell size={18}/>} title={t("Job alert controls","வேலை அறிவிப்பு அமைப்புகள்")} detail={t("Manage browser push from your dashboard","முகப்பில் உலாவி அறிவிப்புகளை நிர்வகிக்கவும்")}/>}<p className="ops-muted">{t("WhatsApp and SMS alerts are not available yet. Browser alerts depend on device support and permission.","WhatsApp, SMS அறிவிப்புகள் தற்போது இல்லை. உலாவி அறிவிப்புகள் சாதனம் மற்றும் அனுமதியைப் பொறுத்தவை.")}</p></article>
   {worker&&<article className="khistory-card"><h2><CalendarClock size={19}/>{t("Working schedule","வேலை நேரம்")}</h2>{!w?<p role="alert">{t("Worker profile unavailable.","பணியாளர் விவரம் கிடைக்கவில்லை.")}</p>:<><div className="ks-choices ks-days">{days.map(([key,en,ta])=><button key={key} aria-pressed={workDays.includes(key)} onClick={()=>setWorkDays(p=>p.includes(key)?p.filter(x=>x!==key):[...p,key])}>{t(en,ta)}</button>)}</div><div className="ks-times"><label className="ops-filter">{t("From","தொடக்கம்")}<input className="ops-input" type="time" value={from} onChange={e=>setFrom(e.target.value)}/></label><label className="ops-filter">{t("To","முடிவு")}<input className="ops-input" type="time" value={to} onChange={e=>setTo(e.target.value)}/></label></div><label className="ks-check"><input type="checkbox" checked={night} onChange={e=>setNight(e.target.checked)}/>{t("Available for night work","இரவு வேலைக்கு தயார்")}</label><button className="khistory-primary" disabled={!!busy||!workDays.length||!from||!to||from===to} onClick={()=>void action("schedule",async()=>{await request("/api/auth/profile","POST",{availability_days:workDays,available_from:from,available_to:to,night_available:night});report("Schedule saved.","வேலை நேரம் சேமிக்கப்பட்டது.");})}>{busy==="schedule"?t("Saving…","சேமிக்கிறது…"):t("Save schedule","நேரத்தை சேமி")}</button></>}</article>}
   {worker&&<article className="khistory-card"><h2><Wallet size={19}/>{t("Payment details","கட்டண விவரங்கள்")}</h2><label className="ops-filter">{t("UPI ID","UPI முகவரி")}<input className="ops-input" placeholder="name@bank" maxLength={100} value={upi} onChange={e=>setUpi(e.target.value)}/></label><p className="ops-muted">{t("Saving a UPI ID does not verify ownership or activate payouts.","UPI முகவரியை சேமிப்பது உரிமைச் சரிபார்ப்பு அல்லது பணம் அனுப்புதலைச் செயல்படுத்தாது.")}</p><button className="khistory-primary" disabled={!!busy||!w||!(/^[^\s@]+@[^\s@]+$/.test(upi.trim())||!upi.trim())} onClick={()=>void action("upi",async()=>{await request("/api/auth/me","PATCH",{upi_id:upi.trim()});report("UPI details saved.","UPI விவரங்கள் சேமிக்கப்பட்டன.");})}>{t("Save UPI details","UPI விவரங்களை சேமி")}</button><button className="khistory-secondary" disabled={priceState==="loading"} onClick={loadPrices}>{t("View market price ranges","சந்தை விலை வரம்புகள்")}</button>{priceState==="loading"&&<p role="status">{t("Loading…","ஏற்றப்படுகிறது…")}</p>}{priceState==="error"&&<p role="alert">{t("Prices unavailable. Retry.","விலை கிடைக்கவில்லை. மீண்டும் முயலவும்.")}</p>}{priceState==="ready"&&(prices.length?prices.map(p=><div className="ops-stat" key={p.id||p.problem_type}><span>{p.display_name}</span><strong>{formatPrice(p.price_min)} – {formatPrice(p.price_max)}</strong></div>):<p>{t("No price ranges available.","விலை வரம்புகள் இல்லை.")}</p>)}</article>}
   <article className="khistory-card"><h2><LifeBuoy size={19}/>{t("Help & support","உதவி மற்றும் ஆதரவு")}</h2><Row href="/help" icon={<LifeBuoy size={18}/>} title={t("Help center","உதவி மையம்")}/><Row href="/dispute" icon={<LifeBuoy size={18}/>} title={t("Report an issue or view cases","சிக்கலை தெரிவிக்க / புகார்களைப் பார்க்க")}/><Row href="/privacy" icon={<ShieldCheck size={18}/>} title={t("Privacy policy","தனியுரிமைக் கொள்கை")}/><Row href="/terms" icon={<ShieldCheck size={18}/>} title={t("Terms of service","சேவை விதிமுறைகள்")}/></article>
   {admin&&<article className="khistory-card"><h2><ShieldCheck size={19}/>{t("Founder operations","நிறுவனர் நிர்வாகம்")}</h2><Row href="/admin" icon={<ShieldCheck size={18}/>} title={t("Open founder dashboard","நிறுவனர் முகப்பைத் திற")}/></article>}
   <article className="khistory-card"><h2>{t("Privacy & account access","தனியுரிமை மற்றும் கணக்கு அணுகல்")}</h2>
    <button className="ks-row" disabled={!!busy} onClick={()=>void action("export",async()=>{const j=await request("/api/privacy/export","POST");if(!j.data)throw Error();const url=URL.createObjectURL(new Blob([JSON.stringify(j.data,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download=j.filename||"kaizy-personal-data.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);report("Data export prepared.","தரவு பதிவிறக்கம் தயாரானது.");})}><span className="ks-icon"><Download size={18}/></span><span className="ks-row-text"><strong>{busy==="export"?t("Preparing…","தயாராகிறது…"):t("Download my data","என் தரவை பதிவிறக்கு")}</strong></span><ChevronRight size={18}/></button>
    <details className="ks-delete"><summary><Trash2 size={18}/>{t("Request account deletion","கணக்கு நீக்க கோரிக்கை")}</summary><p className="ops-muted">{t("Your account will be deactivated after a successful request. Data removal is reviewed separately. Complete open bookings and payments first.","கோரிக்கை வெற்றி பெற்றால் கணக்கு முடக்கப்படும். தரவு நீக்கம் தனியாக பரிசீலிக்கப்படும். நிலுவை பதிவுகள் மற்றும் கட்டணங்களை முடிக்கவும்.")}</p><label className="ops-filter">{t("Type DELETE to confirm","உறுதிப்படுத்த DELETE என உள்ளிடவும்")}<input className="ops-input" value={confirm} onChange={e=>setConfirm(e.target.value)} autoComplete="off"/></label><button className="ks-danger" disabled={!!busy||confirm!=="DELETE"} onClick={()=>void action("delete",async()=>{await request("/api/auth/delete-account","POST",{confirm:"DELETE",reason:"User requested closure from settings"});logout();window.location.replace("/login");})}>{busy==="delete"?t("Submitting…","பதிவாகிறது…"):t("Request closure","கணக்கு மூட கோரிக்கை")}</button></details>
   </article>
  </div>
  <button className="khistory-secondary" disabled={!!busy} onClick={()=>void action("logout",async()=>{await request("/api/auth/logout","POST");logout();window.location.replace("/login");})}><LogOut size={18}/>{busy==="logout"?t("Signing out…","வெளியேறுகிறது…"):t("Sign out","வெளியேறு")}</button>
 </section>;
}
