"use client";
import {useEffect,useState,useCallback} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {ArrowLeft,Bell,LocateFixed,RefreshCw,ShieldCheck} from "lucide-react";
import {useI18n} from "@/components/I18nProvider";
import {useAuth} from "@/stores/AuthStore";
import LoadingShell from "@/components/LoadingShell";
import {isPushSupported,subscribeToPush,unsubscribeFromPush} from "@/lib/push";

type Device={supported:boolean;permission:string;configured:boolean;registered:boolean;anotherDevice:boolean};
async function endpoint(){
  if(!isPushSupported())return "";
  const registration=await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription())?.endpoint||"";
}
export default function NotificationDevicePage(){
 const {locale}=useI18n(),l=(en:string,ta:string)=>locale==="ta"?ta:en;
 const {user,loading}=useAuth(),router=useRouter();
 const [device,setDevice]=useState<Device|null>(null),[busy,setBusy]=useState(""),[notice,setNotice]=useState(""),[gps,setGps]=useState<number|null>(null),[gpsError,setGpsError]=useState(false),[locating,setLocating]=useState(false);
 const refresh=useCallback(async()=>{
  const supported=isPushSupported();
  const r=await fetch("/api/notifications/device",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"status",endpoint:await endpoint()}),cache:"no-store"});
  const j=await r.json();if(!r.ok||!j.success)throw Error();
  setDevice({supported,permission:supported?Notification.permission:"unsupported",configured:j.configured,registered:j.registered,anotherDevice:j.anotherDevice});
 },[]);
 useEffect(()=>{if(loading)return;if(!user){router.replace("/login?redirect=%2Fsettings%2Fnotifications");return;}void refresh().catch(()=>setNotice("status_error"));},[loading,user,router,refresh]);
 async function run(action:string){
  if(busy)return;setBusy(action);setNotice("");
  try{
   if(action==="enable"){setNotice(await subscribeToPush()?"enabled":"enable_error");}
   if(action==="disable"){setNotice(await unsubscribeFromPush()?"disabled":"disable_error");}
   if(action==="test"){
    const r=await fetch("/api/notifications/device",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"test",endpoint:await endpoint()})});
    const j=await r.json();setNotice(j.success?"accepted":r.status===429?"rate":j.result==="expired"?"expired":"test_error");
   }
   await refresh();
  }catch{setNotice("status_error");}finally{setBusy("");}
 }
 function checkGps(){
  if(locating)return;setLocating(true);setGps(null);setGpsError(false);
  const fail=()=>{setGpsError(true);setLocating(false);};
  if(!navigator.geolocation){fail();return;}
  navigator.geolocation.getCurrentPosition(p=>{if(!Number.isFinite(p.coords.accuracy)){fail();return;}setGps(Math.round(p.coords.accuracy));setLocating(false);},fail,{enableHighAccuracy:true,maximumAge:0,timeout:15000});
 }
 if(loading||!user)return <LoadingShell/>;
 const messages:Record<string,string>={
  enabled:l("This device is registered.","இந்த சாதனம் பதிவு செய்யப்பட்டது."),disabled:l("Notifications disabled for this device.","இந்த சாதனத்தில் அறிவிப்புகள் முடக்கப்பட்டன."),
  accepted:l("Push provider accepted the test. Check your phone’s notification tray; delivery is not guaranteed.","சோதனை அனுப்பப்பட்டது. சாதன அறிவிப்புகளைப் பார்க்கவும்; கிடைப்பது உறுதி அல்ல."),
  rate:l("Wait a minute before testing again.","மீண்டும் சோதிக்க ஒரு நிமிடம் காத்திருக்கவும்."),
  expired:l("Registration expired. Enable notifications again.","பதிவு காலாவதியானது. மீண்டும் இயக்கவும்."),
  test_error:l("Test delivery failed. Check permission and retry.","சோதனை தோல்வி. அனுமதியைச் சரிபார்த்து முயலவும்."),
  enable_error:l("Could not enable. Check browser permission and installation.","இயக்க முடியவில்லை. உலாவி அனுமதி மற்றும் நிறுவலைச் சரிபார்க்கவும்."),
  disable_error:l("Could not disable. Retry.","முடக்க முடியவில்லை. மீண்டும் முயலவும்."),
  status_error:l("Could not check device status. Refresh to retry.","சாதன நிலையைச் சரிபார்க்க முடியவில்லை. புதுப்பிக்கவும்.")
 };
 return <section className="kaizy-workspace p-4 sm:p-6 space-y-5" style={{color:"var(--text-1)"}}>
  <header className="flex items-center gap-3"><Link href="/settings" className="khistory-refresh" aria-label={l("Back","திரும்பு")}><ArrowLeft size={20}/></Link><div className="flex-1 min-w-0"><h1 className="text-xl font-black">{l("Device & alerts","சாதனமும் அறிவிப்புகளும்")}</h1><p className="text-sm" style={{color:"var(--text-2)"}}>{l("Check readiness for bookings and urgent jobs.","பதிவு மற்றும் அவசர வேலைக்கான தயார்நிலை.")}</p></div><button className="khistory-refresh" disabled={!!busy} onClick={()=>void run("refresh")} aria-label={l("Refresh","புதுப்பி")}><RefreshCw size={18}/></button></header>
  <article className="khistory-card space-y-3"><h2 className="flex gap-2 items-center font-bold"><Bell size={20}/>{l("Browser notifications","உலாவி அறிவிப்புகள்")}</h2>
   <p className="text-sm" role="status">{!device?l("Checking device…","சாதனத்தைச் சரிபார்க்கிறது…"):!device.supported?l("Not supported here. On iPhone, install Kaizy to the Home Screen and open it there.","இங்கே ஆதரவு இல்லை. iPhone இல் முகப்புத் திரையில் நிறுவி திறக்கவும்."):!device.configured?l("Push service not configured.","அறிவிப்பு சேவை அமைக்கப்படவில்லை."):device.permission==="denied"?l("Permission blocked in browser settings.","உலாவியில் அனுமதி மறுக்கப்பட்டுள்ளது."):device.registered?l("This device is registered.","இந்த சாதனம் பதிவு செய்யப்பட்டுள்ளது."):device.anotherDevice?l("Another device is registered. Enabling here replaces that registration.","வேறு சாதனம் பதிவு செய்யப்பட்டுள்ளது. இங்கே இயக்கினால் அது மாற்றப்படும்."):l("This device is not registered.","இந்த சாதனம் பதிவு செய்யப்படவில்லை.")}</p>
   <button className="khistory-primary" disabled={!!busy||!device?.supported||!device.configured||device.permission==="denied"} onClick={()=>void run("enable")}>{l("Enable / reconnect notifications","அறிவிப்புகளை இயக்க / மீண்டும் இணைக்க")}</button>
   <button className="khistory-secondary" disabled={!!busy||!device?.registered||device.permission!=="granted"} onClick={()=>void run("test")}>{l("Send test to this device","இந்த சாதனத்திற்கு சோதனை அனுப்பு")}</button>
   <button className="khistory-secondary" disabled={!!busy||!device?.supported} onClick={()=>void run("disable")}>{l("Disable on this device","இந்த சாதனத்தில் முடக்கு")}</button>
   {notice&&<p role="status" className="text-sm">{messages[notice]}</p>}
   <Link href="/notifications" className="text-sm font-bold underline">{l("Open in-app notification inbox","செயலி அறிவிப்பு பெட்டி")}</Link>
  </article>
  <article className="khistory-card space-y-3"><h2 className="flex gap-2 items-center font-bold"><LocateFixed size={20}/>{l("GPS accuracy","GPS துல்லியம்")}</h2><p className="text-sm">{l("Checks your current GPS locally. Your coordinates are not sent or saved by this test.","இந்த சோதனையில் இருப்பிடத் தகவல் அனுப்பப்படாது அல்லது சேமிக்கப்படாது.")}</p>
   <button className="khistory-secondary" disabled={locating} onClick={checkGps}>{locating?l("Checking GPS…","GPS சரிபார்க்கிறது…"):l("Check GPS accuracy","GPS துல்லியத்தைச் சரிபார்")}</button>
   {gps!==null&&<p role="status">{l("Reported accuracy","தெரிவிக்கப்பட்ட துல்லியம்")}: ±{gps} m. {gps>200?l("Try outdoors for better accuracy.","மேம்பட்ட துல்லியத்திற்கு வெளியில் முயலவும்."):l("Location is available.","இருப்பிடம் கிடைக்கிறது.")}</p>}
   {gpsError&&<p role="alert">{l("GPS unavailable. Check location permission and retry.","GPS கிடைக்கவில்லை. அனுமதியைச் சரிபார்த்து முயலவும்.")}</p>}
  </article>
  <aside className="khistory-notice flex gap-2"><ShieldCheck size={20} className="shrink-0"/><p>{l("SMS and WhatsApp delivery are not enabled. Browser push may depend on battery settings, connectivity and installation. Keep the app open during urgent jobs.","SMS மற்றும் WhatsApp இயக்கப்படவில்லை. உலாவி அறிவிப்புகள் பேட்டரி, இணையம் மற்றும் நிறுவலைப் பொறுத்தவை. அவசர வேலையில் செயலியை திறந்து வைக்கவும்.")}</p></aside>
 </section>;
}
