"use client";
import { useEffect } from "react";
export default function ServiceWorkerRegistration() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let disposed=false;
    let timer:ReturnType<typeof setInterval>|undefined;
    navigator.serviceWorker.register("/sw.js").then(reg=>{
      if(disposed)return;
      timer=setInterval(()=>void reg.update().catch(()=>{}),60*60*1000);
    }).catch(()=>console.warn("[Kaizy] Service worker unavailable"));
    return ()=>{disposed=true;clearInterval(timer);};
  }, []);
  return null;
}
