"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { authApi } from "@/lib/api";
import type { Account } from "@/lib/types";

interface AccountContextValue {
  /** undefined while loading, null when signed out. */
  account: Account | null | undefined;
  refresh: () => Promise<void>;
}

const AccountContext = createContext<AccountContextValue | null>(null);

export function AccountProvider({ children }: { children: React.ReactNode }) {
  const [account, setAccount] = useState<Account | null | undefined>(undefined);

  const refresh = useCallback(async () => {
    setAccount(await authApi.me().catch(() => null));
  }, []);

  useEffect(() => {
    let alive = true;
    authApi
      .me()
      .catch(() => null)
      .then((a) => alive && setAccount(a));
    return () => {
      alive = false;
    };
  }, []);

  const value = useMemo(() => ({ account, refresh }), [account, refresh]);
  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

export function useAccount() {
  const ctx = useContext(AccountContext);
  if (!ctx) throw new Error("useAccount must be used inside <AccountProvider>");
  return ctx;
}

/** Only same-site paths: never send someone to another site after sign-in. */
export function safeNext(next: string | null | undefined, fallback = "/account"): string {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : fallback;
}

/** Full page load: a new session must not reuse client state (cart, account) from the last one. */
export function hardNavigate(path: string) {
  window.location.assign(new URL(path, window.location.origin).href);
}
