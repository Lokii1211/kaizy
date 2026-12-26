"use client";
import { createContext, useContext, useState, useEffect, ReactNode } from "react";

type Theme = "dark" | "light";
type ThemePreference=Theme|"system";
interface ThemeCtx {theme:Theme;preference:ThemePreference;setPreference:(p:ThemePreference)=>void;toggle:()=>void;isDark:boolean}
const ThemeContext=createContext<ThemeCtx>({theme:"light",preference:"light",setPreference:()=>{},toggle:()=>{},isDark:false});
export function ThemeProvider({children}:{children:ReactNode}){
 const [preference,setPreference]=useState<ThemePreference>("light");
 const [systemDark,setSystemDark]=useState(false);
 const [ready,setReady]=useState(false);
 useEffect(()=>{
   const mq=window.matchMedia("(prefers-color-scheme: dark)");
   setSystemDark(mq.matches);
   const sync=(e:MediaQueryListEvent)=>setSystemDark(e.matches);
   mq.addEventListener("change",sync);
   try{const saved=localStorage.getItem("ks-theme-v2");if(saved==="light"||saved==="dark"||saved==="system")setPreference(saved);}catch{}
   setReady(true);
   return ()=>mq.removeEventListener("change",sync);
 },[]);
 const theme:Theme=preference==="system"?(systemDark?"dark":"light"):preference;
 useEffect(()=>{
   if(!ready)return;
   const root=document.documentElement;root.classList.remove("light","dark");root.classList.add(theme);
   try{localStorage.setItem("ks-theme-v2",preference);}catch{}
   document.querySelector('meta[name="theme-color"]')?.setAttribute("content",theme==="dark"?"#090909":"#092e25");
 },[theme,preference,ready]);
 const toggle=()=>setPreference(theme==="dark"?"light":"dark");
 return <ThemeContext.Provider value={{theme,preference,setPreference,toggle,isDark:theme==="dark"}}>{children}</ThemeContext.Provider>;
}
export const useTheme=()=>useContext(ThemeContext);
