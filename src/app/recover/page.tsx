"use client";
import {useState} from "react";
import Link from "next/link";
import {useI18n} from "@/components/I18nProvider";

export default function Recover(){
  const {locale}=useI18n();
  const t=(en:string,ta:string)=>locale==="ta"?ta:en;
  const [phone,setPhone]=useState("");
  const [sent,setSent]=useState(false);
  const [done,setDone]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function submit(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(busy)return;
    setBusy(true);setError("");
    const form=new FormData(e.currentTarget);
    try{
      const response=await fetch("/api/auth/forgot-password",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({phone,action:sent?"reset":"send",email:form.get("email"),password:form.get("password"),code:form.get("code")})});
      const result=await response.json();
      if(!response.ok || !result.success)setError(result.error || "Please retry.");
      else if(sent)setDone(true);
      else setSent(true);
    }catch{setError("Network unavailable. Please retry.");}finally{setBusy(false);}
  }
  const input="mt-2 block w-full rounded-xl border border-gray-400 p-3 text-base";
  return <section className="p-6 space-y-5" style={{color:"var(--text-1)"}}>
    <Link href="/login" className="block py-2">← {t("Log in","உள்நுழை")}</Link>
    <img src="/kaizy-logo.png" width="48" height="48" alt="Kaizy" className="rounded-xl"/>
    <h1 className="text-2xl font-bold">{t("Recover your account","கணக்கை மீட்டெடுக்கவும்")}</h1>
    {done?<Link className="block underline" href="/login">{t("Password updated. Log in with your email.","கடவுச்சொல் மாற்றப்பட்டது. மின்னஞ்சல் மூலம் உள்நுழையவும்.")}</Link>:
    <form onSubmit={submit} className="grid gap-5">
      <label>{t("Registered mobile number","பதிவு செய்த கைபேசி எண்")}
        <input required pattern="[6-9][0-9]{9}" autoComplete="tel-national" inputMode="tel" className={input} readOnly={sent} value={phone} onChange={e=>setPhone(e.target.value.replace(/\D/g,"").slice(0,10))}/></label>
      {sent&&<>
        <p role="status">{t("If eligible, you’ll receive an SMS code valid for 10 minutes.","தகுதியான எண்ணுக்கு வரும் குறியீடு 10 நிமிடங்களுக்கு செல்லும்.")}</p>
        <label>{t("SMS code","குறியீடு")}<input name="code" autoComplete="one-time-code" required inputMode="numeric" pattern="[0-9]{6}" className={input}/></label>
        <label>{t("Account email. For older accounts without email, enter a new one.","மின்னஞ்சல் இல்லாத பழைய கணக்குக்கு புதிய முகவரியை உள்ளிடவும்.")}<input name="email" type="email" required autoComplete="email" className={input}/></label>
        <label>{t("New password · 8+ characters with a letter and number","புதிய கடவுச்சொல் · குறைந்தது 8 எழுத்துகள், ஓர் ஆங்கில எழுத்தும் எண்ணும் தேவை")}<input name="password" type="password" autoComplete="new-password" minLength={8} required className={input}/></label>
        <button type="button" onClick={()=>{setSent(false);setError("")}}>{t("Change number or resend after 60 seconds","எண்ணை மாற்றவும் அல்லது 60 வினாடிகளுக்குப் பின் மீண்டும் அனுப்பவும்")}</button>
      </>}
      {error&&<p role="alert">{error}</p>}
      <button disabled={busy} className="p-4 bg-orange-500 rounded-xl text-black font-bold">{busy?"…":sent?t("Save password","சேமி"):t("Send code","குறியீட்டை அனுப்பு")}</button>
    </form>}
  </section>
}
