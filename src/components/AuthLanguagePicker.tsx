"use client";
import {useI18n} from "@/components/I18nProvider";
import {Globe2} from "lucide-react";
export default function AuthLanguagePicker(){
 const {locale,setLocale}=useI18n();
 return <div role="group" aria-label={locale==="ta"?"மொழி தேர்வு":"Choose language"} className="kaizy-lang">
   <Globe2 size={17} aria-hidden="true"/>
   <button type="button" lang="en" aria-pressed={locale==="en"} onClick={()=>setLocale("en")}>English</button>
   <button type="button" lang="ta" aria-pressed={locale==="ta"} onClick={()=>setLocale("ta")}>தமிழ்</button>
 </div>;
}
