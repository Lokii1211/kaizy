"use client";
import {useI18n} from "@/components/I18nProvider";
interface LivenessCheckProps{workerId:string;lastVerifiedAt?:string;onVerified:()=>void;onSkip:()=>void}
export default function LivenessCheck({onSkip}:LivenessCheckProps){
 const {locale}=useI18n(),t=(en:string,ta:string)=>locale==="ta"?ta:en;
 return <div role="dialog" aria-modal="true" aria-label={t("Liveness verification","உயிருள்ள நபர் சரிபார்ப்பு")} className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4"><section className="khistory-card w-full max-w-sm"><h2>{t("Verification unavailable","சரிபார்ப்பு கிடைக்கவில்லை")}</h2><p>{t("No live identity check is configured. No verification has been recorded.","உண்மையான அடையாளச் சரிபார்ப்பு அமைக்கப்படவில்லை.")}</p><button className="khistory-primary" onClick={onSkip}>{t("Close","மூடு")}</button></section></div>;
}
