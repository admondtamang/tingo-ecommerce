"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";

type Patch = Record<string, string | number | boolean | null | undefined>;

/**
 * A list's page, sort, search and filters, kept in the URL so reload, back
 * and shared links keep them. Any change other than the page goes back to page 1.
 * Paging, sorting and filters add a history entry (Back undoes them); typing a
 * search replaces the current one.
 *
 *   const lp = useListParams({ defaultSort: "-created_at", filters: ["status"] });
 *   useQuery({ queryKey: [..., lp.params], queryFn: () => api.list(lp.params) });
 */
export function useListParams<F extends string>({ defaultSort, filters = [] }: { defaultSort: string; filters?: readonly F[] }) {
  const search = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const page = Math.max(1, Number(search.get("page")) || 1);
  const perPage = Number(search.get("per_page")) || undefined;
  const sort = search.get("sort") || defaultSort;
  const q = search.get("q") ?? "";
  const filterKey = filters.join(",");
  const filterValues = useMemo(() => {
    const out = {} as Partial<Record<F, string>>;
    for (const f of filterKey ? (filterKey.split(",") as F[]) : []) {
      const v = search.get(f);
      if (v) out[f] = v;
    }
    return out;
  }, [search, filterKey]);

  const set = useCallback(
    (patch: Patch) => {
      const next = new URLSearchParams(search.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined || v === null || v === "" || (k === "sort" && v === defaultSort) || (k === "page" && v === 1)) next.delete(k);
        else next.set(k, String(v));
      }
      if (!("page" in patch)) next.delete("page");
      const qs = next.toString();
      const url = qs ? `${pathname}?${qs}` : pathname;
      const searchOnly = Object.keys(patch).every((k) => k === "q");
      if (searchOnly) router.replace(url, { scroll: false });
      else router.push(url, { scroll: false });
    },
    [search, router, pathname, defaultSort],
  );

  /** What to send to the API (and use in the query key). */
  const params = useMemo(
    () => ({ page, per_page: perPage, sort, q: q || undefined, ...filterValues }),
    [page, perPage, sort, q, filterValues],
  );

  return { page, perPage, sort, q, filters: filterValues, params, set };
}

export type ListParamsState = ReturnType<typeof useListParams>;
