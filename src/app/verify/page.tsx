"use client";
import Link from "next/link";
import {ShieldCheck} from "lucide-react";
import {useI18n} from "@/components/I18nProvider";
export default function VerifyPage(){
 const {locale}=useI18n(),t=(en:string,ta:string)=>locale==="ta"?ta:en;
 return <section className="kaizy-workspace kops"><header className="ops-brand"><ShieldCheck size={28}/><h1>{t("Identity verification","அடையாள சரிபார்ப்பு")}</h1></header><article className="khistory-card"><h2>{t("Not available yet","தற்போது கிடைக்கவில்லை")}</h2><p>{t("Kaizy is preparing secure identity verification. Your profile remains unverified until the genuine verification process is available. Do not upload or share Aadhaar documents here.","பாதுகாப்பான அடையாளச் சரிபார்ப்பு தயாராகிறது. உண்மையான சரிபார்ப்பு கிடைக்கும் வரை உங்கள் சுயவிவரம் சரிபார்க்கப்படவில்லை. ஆதார் ஆவணங்களை இங்கு பகிர வேண்டாம்.")}</p><Link className="khistory-primary" href="/settings">{t("Back to account","கணக்கிற்கு திரும்பு")}</Link></article></section>;
}
