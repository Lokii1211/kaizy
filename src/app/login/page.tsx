"use client";
import {Suspense,useRef,useState} from "react";
import Link from "next/link";
import {useSearchParams} from "next/navigation";
import {useI18n} from "@/components/I18nProvider";
import AuthLanguagePicker from "@/components/AuthLanguagePicker";
import {ArrowLeft,Eye,EyeOff,House,Wrench,LoaderCircle} from "lucide-react";

type Mode="login"|"signup";
type Role="worker"|"hirer";
const skillsList=[
 ["electrician","Electrician","மின் பணியாளர்","⚡"],["plumber","Plumber","பிளம்பர்","🔧"],
 ["mechanic","Mechanic","மெக்கானிக்","🚗"],["ac_repair","AC repair","ஏசி பழுது","❄️"],
 ["carpenter","Carpenter","தச்சர்","🪚"],["mason","Mason","கொத்தனார்","🧱"],
 ["locksmith","Locksmith","பூட்டு பழுது","🔑"],["painter","Painter","பெயிண்டர்","🎨"]
];
function LoginContent(){
 const params=useSearchParams();
 const founder=params.get("redirect")==="/admin";
 const {locale}=useI18n();
 const t=(en:string,ta:string)=>locale==="ta"?ta:en;
 const [mode,setMode]=useState<Mode>(!founder&&params.get("mode")==="signup"?"signup":"login");
 const [role,setRole]=useState<Role>(params.get("role")==="worker"?"worker":"hirer");
 const [useEmail,setUseEmail]=useState(founder),[phone,setPhone]=useState(""),[email,setEmail]=useState(""),[name,setName]=useState("");
 const [password,setPassword]=useState(""),[confirm,setConfirm]=useState(""),[visible,setVisible]=useState(false);
 const [city,setCity]=useState(""),[address,setAddress]=useState(""),[skills,setSkills]=useState<string[]>([]),[serviceArea,setServiceArea]=useState(""),[experience,setExperience]=useState("");
 const [loading,setLoading]=useState(false),[error,setError]=useState("");
 const inFlight=useRef(false);
 const signup=mode==="signup",worker=role==="worker";
 const phoneOk=/^[6-9]\d{9}$/.test(phone),emailOk=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim()),passwordOk=password.length>=8&&/[A-Za-z]/.test(password)&&/\d/.test(password);
 const canSubmit=signup?name.trim()&&phoneOk&&emailOk&&passwordOk&&password===confirm&&(!worker||skills.length>0):(useEmail?emailOk:phoneOk)&&password.length>0;
 function switchMode(next:Mode){if(loading)return;setMode(next);setUseEmail(false);setPassword("");setConfirm("");setVisible(false);setError("");}
 function changePhone(value:string){setPhone(value.replace(/\D/g,"").replace(/^(?:91|0)(?=[6-9]\d{9}$)/,"").slice(0,10));setError("");}
 async function submit(e:React.FormEvent<HTMLFormElement>){
   e.preventDefault();if(!canSubmit||inFlight.current)return;
   inFlight.current=true;setLoading(true);setError("");
   try{
     const body=signup?{name:name.trim(),phone,email:email.trim(),password,userType:role,language:locale==="ta"?"ta":"en",...(worker?{skills,serviceArea:serviceArea.trim(),experienceYears:Number(experience)||0}:{city:city.trim(),address:address.trim()})}:useEmail?{email:email.trim(),password}:{phone,password};
     const res=await fetch(signup?"/api/auth/signup":"/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
     const data=await res.json().catch(()=>({}));
     if(!res.ok||!data.success){
       setError(locale==="ta"?(res.status===401?"மொபைல் எண் அல்லது கடவுச்சொல் தவறாக உள்ளது.":res.status===409?"இந்த கணக்கு ஏற்கனவே உள்ளது. உள்நுழையவும் அல்லது கணக்கை மீட்டெடுக்கவும்.":res.status===429?"பல முறை முயற்சி செய்துள்ளீர்கள். சிறிது நேரம் கழித்து முயலவும்.":"உங்கள் விவரங்களைச் சரிபார்த்து மீண்டும் முயலவும்."):(data.error||"Please check your details and try again."));return;
     }
     const redirect=params.get("redirect");
     const safe=redirect&&/^\/(?![\\/])/.test(redirect)&&new URL(redirect,window.location.origin).origin===window.location.origin;
     window.location.replace(safe?redirect:signup&&data.userType==="worker"?"/register/worker":data.userType==="worker"?"/dashboard/worker":"/dashboard/hirer");
   }catch{setError(t("Network error. Check your connection and try again.","இணைப்பு பிழை. இணையத்தைச் சரிபார்த்து மீண்டும் முயலவும்."));}
   finally{inFlight.current=false;setLoading(false);}
 }
 const label=(id:string,en:string,ta:string)=><label htmlFor={id}>{t(en,ta)}</label>;
 return <div className="kaizy-auth" lang={locale==="ta"?"ta":"en"}>
  <header className="kaizy-auth-top"><Link href="/" className="kaizy-auth-back" aria-label={t("Back to home","முகப்புக்கு திரும்பு")}><ArrowLeft size={20}/><img src="/kaizy-logo.png" alt="" width="34" height="34"/><b>Kaizy</b></Link><AuthLanguagePicker/></header>
  <div className="kaizy-auth-layout">
   <aside className="kaizy-auth-hero">
     <p className="kaizy-auth-eyebrow">{t("Local services · Tamil Nadu","உள்ளூர் சேவைகள் · தமிழ்நாடு")}</p>
     <h1>{founder?t("Founder workspace","நிறுவனர் நிர்வாகம்"):signup?t("Join your neighbourhood network","உங்கள் உள்ளூர் சேவை வலையமைப்பில் இணையுங்கள்"):t("Help is closer than you think.","உதவி உங்கள் அருகிலேயே.")}</h1>
     <p>{founder?t("Sign in with the designated founder account.","நியமிக்கப்பட்ட நிறுவனர் கணக்கில் உள்நுழையவும்."):t("Find skilled workers or discover new jobs near you.","திறமையான பணியாளர்களையும் அருகிலுள்ள வேலைகளையும் கண்டறியுங்கள்.")}</p>
     <img src="/oor.svg" alt="" className="kaizy-auth-art"/>
   </aside>
   <section className="kaizy-auth-panel" aria-label={t("Account","கணக்கு")}>
    <div className="kaizy-auth-tabs" role="group" aria-label={t("Account action","கணக்கு செயல்பாடு")}>
     <button type="button" disabled={loading} aria-pressed={!signup} onClick={()=>switchMode("login")}>{t("Log in","உள்நுழை")}</button>
     <button type="button" disabled={loading||founder} aria-pressed={signup} onClick={()=>switchMode("signup")}>{t("Register","பதிவு செய்")}</button>
    </div>
    <h2>{signup?t("Create your account","உங்கள் கணக்கை உருவாக்குங்கள்"):t("Welcome back","மீண்டும் வருக")}</h2>
    <form onSubmit={submit} className="kaizy-auth-form">
     {signup&&<>
       <p className="kaizy-auth-label">{t("I am joining as","நான் இணைவது")}</p>
       <div className="kaizy-auth-roles" role="group" aria-label={t("Account type","கணக்கு வகை")}>
        <button type="button" aria-pressed={!worker} onClick={()=>setRole("hirer")}><House size={22}/><strong>{t("Customer","வாடிக்கையாளர்")}</strong><span>{t("Book a service","சேவையை பதிவு செய்")}</span></button>
        <button type="button" aria-pressed={worker} onClick={()=>setRole("worker")}><Wrench size={22}/><strong>{t("Worker","பணியாளர்")}</strong><span>{t("Find nearby jobs","அருகில் வேலை தேடு")}</span></button>
       </div>
       {label("auth-name","Full name","முழுப் பெயர்")}<input id="auth-name" required autoComplete="name" value={name} onChange={e=>setName(e.target.value)} placeholder={t("Your name","உங்கள் பெயர்")}/>
     </>}
     {(signup||!useEmail)&&<>{label("auth-phone","Mobile number","மொபைல் எண்")}<div className="kaizy-auth-input"><span>+91</span><input id="auth-phone" name={signup?"phone":"username"} required type="tel" inputMode="tel" autoComplete={signup?"tel-national":"username"} value={phone} onChange={e=>changePhone(e.target.value)} placeholder="98765 43210" maxLength={16}/></div></>}
     {(signup||useEmail)&&<>{label("auth-email","Email address","மின்னஞ்சல்")}<input id="auth-email" name={signup?"email":"username"} required type="email" inputMode="email" autoComplete={signup?"email":"username"} value={email} onChange={e=>{setEmail(e.target.value);setError("");}} placeholder="you@example.com"/></>}
     {!signup&&<button type="button" className="kaizy-auth-link" disabled={loading} onClick={()=>{setUseEmail(v=>!v);setError("");}}>{useEmail?t("Use mobile number instead","மொபைல் எண்ணைப் பயன்படுத்தவும்"):t("Use email instead","மின்னஞ்சலைப் பயன்படுத்தவும்")}</button>}
     {signup&&worker&&<>
       <p className="kaizy-auth-label">{t("Choose at least one skill","குறைந்தது ஒரு திறனைத் தேர்வு செய்யவும்")}</p>
       <div className="kaizy-auth-skills">{skillsList.map(([key,en,ta,icon])=><button type="button" key={key} aria-pressed={skills.includes(key)} onClick={()=>setSkills(old=>old.includes(key)?old.filter(k=>k!==key):[...old,key])}><span aria-hidden>{icon}</span> {t(en,ta)}</button>)}</div>
       {label("auth-area","Service area / city (optional)","சேவை பகுதி / நகரம் (விருப்பம்)")}<input id="auth-area" value={serviceArea} onChange={e=>setServiceArea(e.target.value)} autoComplete="address-level2"/>
       {label("auth-exp","Experience in years (optional)","அனுபவம் ஆண்டுகளில் (விருப்பம்)")}<input id="auth-exp" inputMode="numeric" value={experience} onChange={e=>setExperience(e.target.value.replace(/\D/g,"").slice(0,2))} placeholder="5"/>
     </>}
     {signup&&!worker&&<>
       {label("auth-city","City (optional)","நகரம் (விருப்பம்)")}<input id="auth-city" value={city} onChange={e=>setCity(e.target.value)} autoComplete="address-level2"/>
       {label("auth-address","Home address (optional)","வீட்டு முகவரி (விருப்பம்)")}<input id="auth-address" value={address} onChange={e=>setAddress(e.target.value)} autoComplete="street-address"/>
     </>}
     {label("auth-password",signup?"Create password":"Password",signup?"கடவுச்சொல் உருவாக்கவும்":"கடவுச்சொல்")}
     <div className="kaizy-auth-input"><input id="auth-password" name="password" required type={visible?"text":"password"} autoComplete={signup?"new-password":"current-password"} value={password} onChange={e=>{setPassword(e.target.value);setError("");}}/><button type="button" onClick={()=>setVisible(v=>!v)} aria-label={visible?t("Hide password","கடவுச்சொல்லை மறை"):t("Show password","கடவுச்சொல்லை காட்டு")}>{visible?<EyeOff size={20}/>:<Eye size={20}/>}</button></div>
     {signup&&<><p className="kaizy-auth-hint">{t("At least 8 characters, one letter and one number.","குறைந்தது 8 எழுத்துகள், ஓர் ஆங்கில எழுத்து மற்றும் ஓர் எண்.")}</p>{label("auth-confirm","Confirm password","கடவுச்சொல் உறுதி")}<input id="auth-confirm" required type={visible?"text":"password"} autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)}/>{confirm&&confirm!==password&&<p className="kaizy-auth-error" role="status">{t("Passwords do not match","கடவுச்சொற்கள் பொருந்தவில்லை")}</p>}</>}
     {error&&<p role="alert" className="kaizy-auth-error">{error}</p>}
     <button type="submit" disabled={loading||!canSubmit} className="kaizy-auth-submit">{loading?<><LoaderCircle size={18} className="animate-spin"/>{t("Please wait…","காத்திருக்கவும்…")}</>:signup?t("Create account","கணக்கை உருவாக்கு"):t("Log in","உள்நுழை")}</button>
    </form>
    {!signup&&<Link className="kaizy-auth-recover" href="/recover">{t("Forgot password or older account?","கடவுச்சொல் மறந்துவிட்டதா அல்லது பழைய கணக்கா?")}</Link>}
    <p className="kaizy-auth-legal">{t("By continuing, you agree to the","தொடர்வதன் மூலம் நீங்கள் ஏற்றுக்கொள்வது")} <Link href="/terms">{t("Terms of Service","சேவை விதிமுறைகள்")}</Link> {t("and","மற்றும்")} <Link href="/privacy">{t("Privacy Policy","தனியுரிமைக் கொள்கை")}</Link>.</p>
   </section>
  </div>
 </div>;
}
export default function LoginPage(){return <Suspense fallback={<div className="p-8" role="status">Kaizy…</div>}><LoginContent/></Suspense>;}
