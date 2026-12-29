"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Badge } from "@/components/ds/badge";
import { cx } from "@/components/ds/cx";
import { Pagination } from "@/components/ds/data-table";
import { Select } from "@/components/ds/select";
import { apiFailure, type FieldErrors } from "@/lib/form";
import { useListParams, type ListParamsState } from "./list/use-list-params";
import { adminKeys } from "./query-keys";

export const shortDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

/** What sits under AdminHeader. `narrow` for forms. */
export function AdminPage({ narrow, children }: { narrow?: boolean; children: ReactNode }) {
  return <div className={cx("flex w-full flex-col gap-4 p-4 md:p-6 lg:px-8", narrow && "max-w-314")}>{children}</div>;
}

/** Around a list. On phones the rows are cards of their own, so the box starts at `md`. */
export function ListBox({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-3 md:rounded-xl md:border md:border-divider md:bg-surface-raised md:p-4">{children}</div>;
}

/** One page of a platform list, kept while the next page loads. */
export function usePlatformList<P extends object, R>(list: string, params: P, load: (p: P) => Promise<R>) {
  return useQuery({ queryKey: adminKeys.platform(list, params), queryFn: () => load(params), placeholderData: keepPreviousData });
}

/** For a list the API sends whole: the rows of the page in the URL, and the page bar. */
export function usePagedRows<T>(rows: T[] | undefined) {
  const lp = useListParams({ defaultSort: "" });
  const perPage = Math.max(1, Math.min(lp.perPage ?? 25, 100));
  const page = rows ? Math.min(lp.page, Math.max(1, Math.ceil(rows.length / perPage))) : lp.page;
  return {
    items: useMemo(() => rows?.slice((page - 1) * perPage, page * perPage), [rows, page, perPage]),
    bar: rows && <Pagination page={page} perPage={perPage} total={rows.length} onPage={(page) => lp.set({ page })} onPerPage={(per_page) => lp.set({ per_page })} />,
  };
}

/** On phones, where a list shows cards and has no column headers to sort by. */
export function SortSelect({ id, lp, options }: { id: string; lp: Pick<ListParamsState, "sort" | "set">; options: { value: string; label: string }[] }) {
  return (
    <span className="md:hidden">
      <Select id={id} aria-label="Sort by" value={lp.sort} onChange={(v) => lp.set({ sort: v })} options={options} />
    </span>
  );
}

/** A save handler that maps API field errors onto the form. */
export function useSave() {
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (op: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setFailure(null);
    setErrors({});
    try {
      await op();
      return true;
    } catch (err) {
      const f = apiFailure(err);
      setErrors(f.fields);
      setFailure(f.message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  /** For a form that opens again: nothing left of the last try. */
  const reset = useCallback(() => {
    setErrors({});
    setFailure(null);
  }, []);
  return { errors, setErrors, failure, busy, run, reset };
}

/** Active / Inactive and the like. */
export function OnOffBadge({ on, yes, no }: { on: boolean; yes: string; no: string }) {
  return <Badge variant={on ? "success" : "secondary"}>{on ? yes : no}</Badge>;
}
