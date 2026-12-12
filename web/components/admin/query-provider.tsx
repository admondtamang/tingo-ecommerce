"use client";

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { ApiRequestError } from "@/lib/api";

/** A 401 anywhere means the session ended: go to sign-in (full load drops all cached data). */
function onError(err: unknown) {
  if (err instanceof ApiRequestError && err.status === 401 && !window.location.pathname.startsWith("/admin/login")) {
    window.location.assign(new URL("/admin/login", window.location.origin).href);
  }
}

/** Client errors (4xx) are answers, not outages: never retry them. */
function retry(count: number, err: unknown) {
  if (err instanceof ApiRequestError && err.status < 500) return false;
  return count < 2;
}

/** TanStack Query for every admin read and write. One client per browser tab. */
export function AdminQueryProvider({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        queryCache: new QueryCache({ onError }),
        mutationCache: new MutationCache({ onError }),
        defaultOptions: {
          queries: { staleTime: 15_000, retry, refetchOnWindowFocus: true },
          mutations: { retry: false },
        },
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
