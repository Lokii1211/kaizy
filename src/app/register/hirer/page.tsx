"use client";
import {useState,useEffect,useRef} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {useAuth} from "@/stores/AuthStore";
import {useI18n} from "@/components/I18nProvider";
import AuthLanguagePicker from "@/components/AuthLanguagePicker";
export default function HirerRegisterPage(){
 const {locale}=useI18n();const t=(en:string,ta:string)=>locale==="ta"?ta:en;
 const {user,loading}=useAuth();const router=useRouter();
 const [name,setName]=useState(""),[company,setCompany]=useState(""),[city,setCity]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const lock=useRef(false);
 useEffect(()=>{if(!loading&&!user)router.replace("/login?mode=signup&role=hirer");if(user)setName(old=>old||user.name);},[loading,user,router]);
 async function save(e:React.FormEvent<HTMLFormElement>){
  e.preventDefault();if(lock.current||!name.trim())return;lock.current=true;setBusy(true);setError("");
  try{const res=await fetch("/api/auth/me",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:name.trim(),company_name:company.trim(),city:city.trim(),language:locale==="ta"?"ta":"en"})});const j=await res.json();if(!res.ok||!j.success)throw Error();router.replace("/dashboard/hirer");}
  catch{setError(t("Profile could not be saved. Please retry.","சுயவிவரத்தை சேமிக்க முடியவில்லை. மீண்டும் முயலவும்."));}finally{lock.current=false;setBusy(false);}
 }
 return <main className="kaizy-register kaizy-auth p-5">
   <header className="kaizy-auth-top"><Link href="/" className="kaizy-auth-back"><img src="/kaizy-logo.png" width="34" height="34" alt=""/>Kaizy</Link><AuthLanguagePicker/></header>
   <section className="kaizy-auth-panel">
   {loading||!user?<p role="status">{t("Checking account…","கணக்கை சரிபார்க்கிறது…")}</p>:user.user_type!=="hirer"?<><p>{t("Customer account required","வாடிக்கையாளர் கணக்கு தேவை")}</p><Link href="/dashboard/worker">{t("Worker dashboard","பணியாளர் முகப்பு")}</Link></>:<>
   <h1 className="text-xl font-bold">{t("Complete your profile","உங்கள் சுயவிவரத்தை நிறைவு செய்க")}</h1><p className="kaizy-auth-hint mb-4">{t("Business details are optional.","நிறுவன விவரங்கள் விருப்பத்திற்குரியவை.")}</p>
   <form className="kaizy-auth-form" onSubmit={save}>
     <label htmlFor="customer-name">{t("Full name","முழுப் பெயர்")}</label><input id="customer-name" value={name} onChange={e=>setName(e.target.value)} autoComplete="name" required/>
     <label htmlFor="customer-company">{t("Business name (optional)","நிறுவனத்தின் பெயர் (விருப்பம்)")}</label><input id="customer-company" value={company} onChange={e=>setCompany(e.target.value)} autoComplete="organization"/>
     <label htmlFor="customer-city">{t("City (optional)","நகரம் (விருப்பம்)")}</label><input id="customer-city" value={city} onChange={e=>setCity(e.target.value)} autoComplete="address-level2"/>
     {error&&<p className="kaizy-auth-error" role="alert">{error}</p>}
     <button type="submit" className="kaizy-auth-submit" disabled={busy||!name.trim()}>{busy?t("Saving…","சேமிக்கிறது…"):t("Save profile","சுயவிவரத்தை சேமி")}</button>
   </form>
   </>}
   </section>
 </main>;
}
