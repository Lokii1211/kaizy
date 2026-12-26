"use client";
import {useEffect,useState,useRef,useCallback,Suspense} from "react";
import Link from "next/link";
import {useRouter,useSearchParams} from "next/navigation";
import {ArrowLeft,Send,MessageCircle,RefreshCw} from "lucide-react";
import {useI18n} from "@/components/I18nProvider";
import {useAuth} from "@/stores/AuthStore";
import LoadingShell from "@/components/LoadingShell";

type Message={id:string;sender_id:string;content:string;created_at:string};
type Draft={id:string;content:string};
function Conversation({bookingId,userId,worker}:{bookingId:string;userId:string;worker:boolean}){
 const {locale}=useI18n(),l=(en:string,ta:string)=>locale==="ta"?ta:en;
 const [messages,setMessages]=useState<Message[]>([]);
 const [input,setInput]=useState("");
 const [ready,setReady]=useState(false);
 const [refreshError,setRefreshError]=useState(false);
 const [blocked,setBlocked]=useState(false);
 const [canSend,setCanSend]=useState(false);
 const [sending,setSending]=useState(false);
 const [sendError,setSendError]=useState(false);
 const [notice,setNotice]=useState("");
 const [cycle,setCycle]=useState(0);
 const [pending,setPending]=useState<Draft|null>(null);
 const pendingRef=useRef<Draft|null>(null);
 const busy=useRef(false), list=useRef<HTMLDivElement>(null), bottom=useRef(true),mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{
   const control=new AbortController();let timer:ReturnType<typeof setTimeout>,running=false,failures=0;
   async function refresh(){
     if(running||control.signal.aborted)return;
     clearTimeout(timer);
     if(!navigator.onLine){setRefreshError(true);return;}
     running=true;
     try{
       const res=await fetch("/api/chat?limit=100&booking_id="+encodeURIComponent(bookingId),{signal:control.signal,cache:"no-store"});
       const json=await res.json();
       if(control.signal.aborted)return;
       if([401,403,404].includes(res.status)){setBlocked(true);setReady(true);setCanSend(false);setMessages([]);return;}
       if(!res.ok||!json.success||!Array.isArray(json.data))throw Error();
       failures=0;setBlocked(false);setRefreshError(false);setReady(true);setCanSend(json.canSend!==false);
       setMessages(old=>{const next=json.data as Message[];return old.length===next.length&&old.every((m,i)=>m.id===next[i].id)?old:next;});
       const draft=pendingRef.current;
       if(draft&&json.data.some((m:Message)=>m.id===draft.id)){pendingRef.current=null;setPending(null);setSendError(false);setInput(old=>old.trim()===draft.content?"":old);}
     }catch{if(!control.signal.aborted){failures++;setRefreshError(true);}}
     finally{running=false;if(!control.signal.aborted)timer=setTimeout(refresh,document.hidden?30000:Math.min(30000,4000*2**Math.min(failures,3)));}
   }
   const wake=()=>{if(!document.hidden)refresh();};refresh();window.addEventListener("online",wake);document.addEventListener("visibilitychange",wake);
   return()=>{control.abort();clearTimeout(timer);window.removeEventListener("online",wake);document.removeEventListener("visibilitychange",wake);};
 },[bookingId,cycle]);
 useEffect(()=>{if(bottom.current&&list.current)list.current.scrollTop=list.current.scrollHeight;},[messages.length]);
 const send=useCallback(async()=>{
   if(busy.current||!ready||!canSend||blocked)return;
   const content=input.trim();const old=pendingRef.current;
   if(!old&&!content)return;
   const draft=old??{id:crypto.randomUUID(),content};
   pendingRef.current=draft;setPending(draft);setSending(true);busy.current=true;setSendError(false);setNotice("");
   try{
     const res=await fetch("/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({bookingId,content:draft.content,messageId:draft.id}),signal:AbortSignal.timeout(15000)});
     const json=await res.json();
     if(!mounted.current)return;
     if([401,403,404,409].includes(res.status)){setCanSend(false);setCycle(n=>n+1);}
     if(!res.ok||!json.success||!json.data?.id)throw Error();
     bottom.current=true;
     setMessages(old=>old.some(m=>m.id===json.data.id)?old:[...old,json.data]);setInput(v=>v.trim()===draft.content?"":v);pendingRef.current=null;setPending(null);setCycle(n=>n+1);
   }catch{if(mounted.current)setSendError(true);}
   finally{busy.current=false;if(mounted.current)setSending(false);}
 },[input,bookingId,ready,canSend,blocked]);
 const quick=worker?[[ "On my way","வழியில் உள்ளேன்"],["I have arrived","வந்துவிட்டேன்"],["Please share a landmark","அருகிலுள்ள அடையாளத்தைக் கூறவும்"]]:[["I am available","நான் தயாராக உள்ளேன்"],["Please confirm visit time","வருகை நேரத்தை உறுதி செய்யவும்"],["Please share an update","வேலை நிலையை தெரிவிக்கவும்"]];
 const back=worker?"/worker/my-jobs":"/hirer/my-jobs";
 return <section className="kaizy-workspace kchat">
  <header className="kchat-head">
   <Link aria-label={l("Back to bookings","பதிவுகளுக்கு திரும்பு")} href={back}><ArrowLeft size={22}/></Link>
   <div className="min-w-0 flex-1"><h1>{worker?l("Customer chat","வாடிக்கையாளர் உரையாடல்"):l("Worker chat","பணியாளர் உரையாடல்")}</h1><p>{refreshError?l("Connection interrupted","இணைப்பு துண்டிக்கப்பட்டது"):ready&&!blocked?l("Booking conversation","பதிவு உரையாடல்"):l("Checking conversation…","உரையாடலை சரிபார்க்கிறது…")}</p></div>
   <button aria-label={l("Refresh messages","செய்திகளை புதுப்பி")} onClick={()=>setCycle(n=>n+1)}><RefreshCw size={20}/></button>
  </header>
  <div className="kchat-list" ref={list} onScroll={()=>{const el=list.current;if(el)bottom.current=el.scrollHeight-el.scrollTop-el.clientHeight<90;}}>
   {refreshError&&<div className="khistory-notice" role="alert">{l("Messages could not refresh. Showing last loaded messages.","செய்திகளை புதுப்பிக்க முடியவில்லை.")}<button className="underline" onClick={()=>setCycle(n=>n+1)}>{l("Retry","மீண்டும் முயலவும்")}</button></div>}
   {blocked?<div className="khistory-empty"><h2>{l("Conversation not available","உரையாடல் கிடைக்கவில்லை")}</h2><Link className="khistory-primary" href={back}>{l("My bookings","என் பதிவுகள்")}</Link></div>:!ready&&!refreshError?<p role="status">{l("Loading messages…","செய்திகள் ஏற்றப்படுகின்றன…")}</p>:ready&&messages.length===0&&!refreshError?<div className="khistory-empty"><MessageCircle size={32}/><h2>{l("Start a conversation","உரையாடலைத் தொடங்கவும்")}</h2><p>{l("Confirm the visit and discuss the job.","வருகை நேரம் மற்றும் வேலை விவரங்களை பேசுங்கள்.")}</p></div>:null}
   {messages.map(m=><div key={m.id} className={"kchat-row "+(m.sender_id===userId?"mine":"")}><article><p>{m.content}</p><time>{new Date(m.created_at).toLocaleTimeString(locale==="ta"?"ta-IN":"en-IN",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit"})}</time></article></div>)}
   {ready&&!canSend&&!blocked&&<p role="status" className="text-sm">{l("This conversation is read-only until a worker is assigned or after cancellation.","பணியாளர் ஒதுக்கப்படும் வரை அல்லது ரத்துக்குப் பிறகு படிக்க மட்டும் முடியும்.")}</p>}
  </div>
  <footer className="kchat-compose">
   {sendError&&<div className="khistory-notice" role="alert">{l("Delivery not confirmed. Retry the same message.","செய்தி அனுப்பப்பட்டது உறுதியாகவில்லை. மீண்டும் முயலவும்.")}<button disabled={sending||!canSend} className="underline" onClick={send}>{l("Retry message","செய்தியை மீண்டும் அனுப்பு")}</button>{pending&&<p className="break-words">{pending.content}</p>}</div>}
   {notice&&<p role="status">{notice}</p>}
   <div className="kchat-quick">{quick.map(([en,ta])=><button key={en} disabled={!canSend||sending||!!pending} onClick={()=>setInput(l(en,ta))}>{l(en,ta)}</button>)}</div>
   <form onSubmit={e=>{e.preventDefault();send();}} className="flex items-end gap-2">
    <textarea rows={1} value={input} onChange={e=>setInput(e.target.value)} maxLength={1000} disabled={!canSend||sending||!!pending} placeholder={l("Type a message…","செய்தியை உள்ளிடவும்…")} aria-label={l("Message","செய்தி")}/>
    <button type="submit" aria-label={l("Send message","செய்தியை அனுப்பு")} disabled={!canSend||sending||(!input.trim()&&!pending)} className="kchat-send"><Send size={20}/></button>
   </form>
  </footer>
 </section>;
}
function ChatContent(){
 const id=useSearchParams().get("bookingId")||"",router=useRouter(),{user,loading}=useAuth(),{locale}=useI18n();
 useEffect(()=>{if(!loading&&!user)router.replace("/login?redirect="+encodeURIComponent("/chat?bookingId="+id));},[loading,user,id,router]);
 if(loading||!user)return <LoadingShell/>;
 if(!id)return <section className="kaizy-workspace p-5 space-y-4"><h1>{locale==="ta"?"உரையாடல்":"Booking chat"}</h1><p>{locale==="ta"?"பதிவை தேர்வு செய்து உரையாடலை திறக்கவும்.":"Choose a booking to open its conversation."}</p><Link className="khistory-primary" href="/my-bookings">{locale==="ta"?"என் பதிவுகள்":"My bookings"}</Link></section>;
 return <Conversation key={user.id+":"+id} bookingId={id} userId={user.id} worker={user.user_type==="worker"}/>;
}
export default function ChatPage(){return <Suspense fallback={<LoadingShell/>}><ChatContent/></Suspense>;}
