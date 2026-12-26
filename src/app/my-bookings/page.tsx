"use client";

import { useEffect, Suspense } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/stores/AuthStore";
import LoadingShell from "@/components/LoadingShell";

// ============================================================
// /my-bookings — Role-based forward to /hirer/my-jobs or /worker/my-jobs
// ============================================================

function MyBookingsSwitcherContent() {
  const router = useRouter();
  const { userType,loading,user } = useAuth();

  useEffect(() => {
    if(loading)return;
    if(!user){router.replace("/login");return;}
    if (userType === "worker") {
      router.replace("/worker/my-jobs");
    } else {
      router.replace("/hirer/my-jobs");
    }
  }, [userType,router,loading,user]);

  return <LoadingShell />;
}

export default function MyBookingsPage() {
  return (
    <Suspense fallback={<LoadingShell />}>
      <MyBookingsSwitcherContent />
    </Suspense>
  );
}
