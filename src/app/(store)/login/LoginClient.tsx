"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { OtpLogin } from "@/components/OtpLogin";
import { safeNext } from "@/lib/auth/otpRules";

export function LoginClient() {
  const router = useRouter();
  // Only paths on this site (a crafted ?next=//other-site would otherwise send people away after signing in).
  const next = safeNext(useSearchParams().get("next"));
  return <OtpLogin onDone={() => { router.push(next); router.refresh(); }} />;
}
