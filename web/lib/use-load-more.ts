"use client";

import { useEffect, useRef, useState } from "react";
import type { ListResponse } from "./types";

/** Loads by itself this often, then waits for "Show more": otherwise nobody reaches what is below the list. */
const AUTO_LOADS = 4;

/** Puts new rows after the ones on screen. A row that moved to the next page meanwhile is not shown twice. */
export function addRows<T>(rows: T[], more: T[], rowKey: (row: T) => string | number): T[] {
  const shown = new Set(rows.map(rowKey));
  return [...rows, ...more.filter((r) => !shown.has(rowKey(r)))];
}

type Options<T> = {
  /** Which list this is, such as its address. Another one starts again at `first`. */
  id: string;
  /** The page that is there already. */
  first: ListResponse<T>;
  load: (page: number) => Promise<ListResponse<T>>;
  rowKey: (row: T) => string;
};

/** A list that grows page by page. Show it with <LoadMore>. */
export function useLoadMore<T>({ id, first, load, rowKey }: Options<T>) {
  const start = { id, rows: first.items, page: first.page, total: first.total, loads: 0, status: "idle" as "idle" | "loading" | "failed" };
  const [kept, setList] = useState(start);
  const list = kept.id === id ? kept : start;
  if (kept.id !== id) setList(start);

  const asked = useRef(""); // on its way: scrolling and a click can ask for the same page at once
  const rowsRef = useRef<HTMLUListElement>(null);
  const focusOn = useRef<{ id: string; row: number } | null>(null);

  // "Show more" was pressed: go on at the first new row, because the link moves down or is gone.
  useEffect(() => {
    const to = focusOn.current;
    focusOn.current = null;
    if (to?.id === id) rowsRef.current?.children[to.row]?.querySelector("a")?.focus({ preventScroll: true });
  }, [id, list.rows]);

  async function next(byItself: boolean) {
    const page = list.page + 1;
    if (asked.current === `${id} ${page}`) return;
    asked.current = `${id} ${page}`;
    // An answer for a list that is no longer shown is dropped.
    const change = (to: (l: typeof start) => Partial<typeof start>) => setList((l) => (l.id === id ? { ...l, ...to(l) } : l));
    change(() => ({ status: "loading" }));
    try {
      const got = await load(page);
      if (!byItself) focusOn.current = { id, row: list.rows.length };
      change((l) => (l.page >= page ? { status: "idle" } : { rows: addRows(l.rows, got.items, rowKey), page, total: got.total, loads: byItself ? l.loads + 1 : 0, status: "idle" }));
    } catch {
      change(() => ({ status: "failed" }));
    } finally {
      // The same list can come back later and need this page again (All, Tops, All).
      if (asked.current === `${id} ${page}`) asked.current = "";
    }
  }

  const before = (first.page - 1) * first.per_page;
  return {
    rows: list.rows,
    rowsRef,
    more: {
      page: list.page,
      total: list.total,
      shown: before + list.rows.length,
      status: list.status,
      /** Nothing after this page. */
      done: list.page * first.per_page >= list.total,
      /** It all fits on the first page. */
      single: first.page === 1 && list.total <= first.per_page,
      byItself: list.loads < AUTO_LOADS && list.status === "idle",
      next,
    },
  };
}

export type More = ReturnType<typeof useLoadMore>["more"];
