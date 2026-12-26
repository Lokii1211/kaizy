"use client";
import { House, Wrench, CalendarDays, UserRound, Zap, Wallet } from "lucide-react";
import { useI18n } from "./I18nProvider";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/stores/AuthStore";

// ============================================================
// MOBILE NAV — Stitch "Digital Artisan" Bottom Dock
// Uses AuthStore for instant role detection (no cookie parsing)
// ============================================================

interface NavItem {
  emoji: string;
  label: string;
  href: string;
  isCta?: boolean;
}

const hirerNav: NavItem[] = [
  { emoji: "🏠", label: "Home", href: "/" },
  { emoji: "🛠️", label: "Book", href: "/booking", isCta: true },
  { emoji: "📋", label: "Bookings", href: "/my-bookings" },
  { emoji: "👤", label: "Profile", href: "/settings" },
];

const workerNav: NavItem[] = [
  { emoji: "🏠", label: "Home", href: "/dashboard/worker" },
  { emoji: "⚡", label: "My jobs", href: "/worker/my-jobs" },
  { emoji: "💰", label: "Earnings", href: "/earnings" },
  { emoji: "👤", label: "Profile", href: "/settings" },
];

const hideOnRoutes = [
  "/login",
  "/recover",
  "/welcome",
  "/register",
  "/onboarding",
  "/tracking",
  "/hirer/tracking",
  "/chat",
  "/hirer/chat",
  "/worker/chat",
  "/booking",
  "/hirer/booking",
  "/active-job",
  "/worker/active-job",
  "/emergency",
  "/verify",
  "/delete-account",
];

export default function MobileNav() {
  const {locale}=useI18n();
  const pathname = usePathname();
  const { userType, user, loading } = useAuth();

  // Hide nav on specified sub-flows & active execution screens
  if (/^\/worker\/[0-9a-f-]{36}$/i.test(pathname) || hideOnRoutes.some(p => pathname === p || pathname.startsWith(p + "/"))) return null;

  if(loading)return null;
  const navItems = userType === "worker" ? workerNav : hirerNav.map(item=>item.href==="/"&&user?{...item,href:"/dashboard/hirer"}:item);

  const icons=userType==="worker"?[House,Zap,Wallet,UserRound]:[House,Wrench,CalendarDays,UserRound];
  const labels=userType==="worker"?["முகப்பு","வேலைகள்","வருமானம்","கணக்கு"]:["முகப்பு","பதிவு","பதிவுகள்","கணக்கு"];
  return <nav aria-label={locale==="ta"?"வழிசெலுத்தல்":"Main"} className="fixed inset-x-0 bottom-0 z-50 grid grid-cols-4 lg:hidden"
    style={{background:"var(--bg-app)",borderTop:"1px solid var(--border-1)",paddingBottom:"env(safe-area-inset-bottom)"}}>
    {navItems.map(({href,label},i)=>{
      const active=pathname===href || pathname.startsWith(href+"/") || (href==="/my-bookings"&&pathname.startsWith("/hirer/my-jobs")) || (href==="/"&&pathname==="/dashboard/hirer");
      const Icon=icons[i];
      return <Link key={href} href={href} aria-current={active?"page":undefined} className="flex flex-col items-center gap-1 py-3 text-xs font-bold"
        style={{color:active?"var(--text-1)":"var(--text-2)"}}>
        <Icon size={22} color={active?"#f56a14":"currentColor"} aria-hidden/>
        {locale==="ta"?labels[i]:label}
      </Link>;
    })}
  </nav>;
}
