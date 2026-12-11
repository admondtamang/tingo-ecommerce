"use client";

import Link from "next/link";
import { CircleUser, LogIn } from "lucide-react";
import { useAccount } from "./account-provider";

export function AccountButton() {
  const { account } = useAccount();
  const base =
    "inline-flex items-center justify-center gap-2 rounded-lg px-3 h-10 font-body text-label-lg font-semibold text-on-surface " +
    "hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
  if (account === undefined) return <span className="inline-block w-24 h-10" aria-hidden="true" />;
  if (!account) {
    return (
      <Link href="/account/login" className={base}>
        <LogIn className="size-[18px]" aria-hidden="true" />
        <span className="hidden sm:inline">Sign in</span>
        <span className="sr-only sm:hidden">Sign in</span>
      </Link>
    );
  }
  return (
    <Link href="/account" className={base} aria-label={`Your account (${account.email})`}>
      <CircleUser className="size-[18px]" aria-hidden="true" />
      <span className="hidden sm:inline">Account</span>
    </Link>
  );
}
