"use client";
import Link from "next/link";
import {ShieldCheck} from "lucide-react";
import {useI18n} from "@/components/I18nProvider";
export default function Verification(){
 const {locale}=useI18n(),t=(en:string,ta:string)=>locale==="ta"?ta:en;
 return <section className="kaizy-workspace kops"><header className="ops-brand"><ShieldCheck size={28}/><div><h1>{t("Identity verification","அடையாள சரிபார்ப்பு")}</h1><p className="ops-muted">{t("Step 4 of 6","படி 4 / 6")}</p></div></header><article className="khistory-card"><h2>{t("Verification deferred","சரிபார்ப்பு ஒத்திவைக்கப்பட்டது")}</h2><p>{t("Secure ID verification is not available yet. You can complete profile setup, but you won't be marked identity-verified. Do not submit Aadhaar or sensitive documents.","பாதுகாப்பான அடையாளச் சரிபார்ப்பு தற்போது இல்லை. சுயவிவரத்தை முடிக்கலாம்; அடையாளம் சரிபார்க்கப்பட்டதாகக் குறிக்கப்படாது. ஆதார் ஆவணங்களை அனுப்ப வேண்டாம்.")}</p><Link href="/onboarding/worker/availability" className="khistory-primary">{t("Continue profile setup","சுயவிவர அமைப்பைத் தொடரவும்")}</Link></article></section>;
}
