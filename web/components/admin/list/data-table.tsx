"use client";

import { flexRender, getCoreRowModel, useReactTable, type ColumnDef, type RowData, type SortingState } from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from "lucide-react";
import { cls } from "../../ui";

declare module "@tanstack/react-table" {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the generics must match the library's declaration
  interface ColumnMeta<TData extends RowData, TValue> {
    /** Right-align numbers. */
    align?: "right";
    /** Classes for this column's cells. */
    className?: string;
    /** A first click sorts descending (dates, money, counts). */
    descFirst?: boolean;
  }
}

/** "-created_at" ⇄ TanStack's sorting state. */
function toSorting(sort: string): SortingState {
  return sort ? [{ id: sort.replace(/^-/, ""), desc: sort.startsWith("-") }] : [];
}

/**
 * A server-sorted, server-paged table (TanStack Table, manual mode). A
 * column sorts when it has enableSorting and its id is an API sort field.
 * With `card`, phones get one card per row instead of the table.
 */
export function DataTable<T>({
  columns,
  data,
  sort,
  onSort,
  loading,
  empty,
  card,
  getRowId,
  minWidth = 720,
  caption,
}: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- column value types differ per column
  columns: ColumnDef<T, any>[];
  data: T[] | undefined;
  sort?: string;
  onSort?: (sort: string) => void;
  loading?: boolean;
  empty: React.ReactNode;
  card?: (row: T) => React.ReactNode;
  getRowId?: (row: T) => string;
  minWidth?: number;
  caption?: string;
}) {
  // TanStack Table returns new functions each render; React Compiler skips memoizing this component (expected).
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: data ?? [],
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId,
    manualSorting: true,
    manualPagination: true,
    enableSortingRemoval: false,
    state: { sorting: toSorting(sort ?? "") },
    defaultColumn: { enableSorting: false },
  });

  function toggle(id: string, descFirst: boolean) {
    if (!onSort) return;
    const current = toSorting(sort ?? "")[0];
    const desc = current?.id === id ? !current.desc : descFirst;
    onSort(desc ? `-${id}` : id);
  }

  const rows = table.getRowModel().rows;
  const busy = loading && !data;
  return (
    <>
      {card && (
        <ul className="md:hidden flex flex-col gap-3" aria-busy={loading}>
          {busy && <li className="h-24 rounded-xl bg-surface-container animate-pulse" />}
          {!busy && rows.length === 0 && (
            <li className="rounded-xl border border-outline-variant bg-surface-container-lowest px-4 py-8 text-center font-body text-on-surface-variant">{empty}</li>
          )}
          {rows.map((r) => (
            <li key={r.id}>{card(r.original)}</li>
          ))}
        </ul>
      )}
      <div className={`${cls.card} overflow-x-auto ${card ? "hidden md:block" : ""} ${loading && data ? "opacity-60 transition-opacity" : ""}`} aria-busy={loading}>
        <table className="w-full font-body text-body-md" style={{ minWidth }}>
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((h, i) => {
                  const meta = h.column.columnDef.meta;
                  const sorted = h.column.getIsSorted();
                  const pad = i === 0 ? "pl-6 pr-4" : i === hg.headers.length - 1 ? "pl-4 pr-6" : "px-4";
                  const label = h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext());
                  return (
                    <th
                      key={h.id}
                      scope="col"
                      aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                      className={`${pad} py-3 font-semibold ${meta?.align === "right" ? "text-right" : "text-left"}`}
                    >
                      {h.column.getCanSort() && onSort ? (
                        <button
                          type="button"
                          onClick={() => toggle(h.column.id, !!meta?.descFirst)}
                          className={`inline-flex items-center gap-1 rounded hover:text-on-surface ${meta?.align === "right" ? "flex-row-reverse" : ""} ${sorted ? "text-on-surface" : ""}`}
                        >
                          {label}
                          {sorted === "asc" ? (
                            <ArrowUp className="size-3.5" aria-hidden="true" />
                          ) : sorted === "desc" ? (
                            <ArrowDown className="size-3.5" aria-hidden="true" />
                          ) : (
                            <ArrowUpDown className="size-3.5 opacity-40" aria-hidden="true" />
                          )}
                        </button>
                      ) : (
                        label
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {busy &&
              [0, 1, 2].map((i) => (
                <tr key={i} className="border-t border-outline-variant">
                  <td colSpan={columns.length} className="px-6 py-4">
                    <div className="h-5 rounded bg-surface-container animate-pulse" />
                  </td>
                </tr>
              ))}
            {!busy && rows.length === 0 && (
              <tr>
                <td colSpan={columns.length} className="px-6 py-10 text-center text-on-surface-variant">
                  {empty}
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-outline-variant align-top">
                {r.getVisibleCells().map((cell, i, all) => {
                  const meta = cell.column.columnDef.meta;
                  const pad = i === 0 ? "pl-6 pr-4" : i === all.length - 1 ? "pl-4 pr-6" : "px-4";
                  return (
                    <td key={cell.id} className={`${pad} py-3 ${meta?.align === "right" ? "text-right" : ""} ${meta?.className ?? ""}`}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

const pageSizes = [25, 50, 100];

/** "1–25 of 132", page size, previous/next. Hidden when everything fits on the first page at the smallest size. */
export function Pagination({
  page,
  perPage,
  total,
  onPage,
  onPerPage,
}: {
  page: number;
  perPage: number;
  total: number;
  onPage: (page: number) => void;
  onPerPage?: (perPage: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / perPage));
  if (page === 1 && total <= Math.min(perPage, pageSizes[0])) return null;
  const first = total === 0 ? 0 : (page - 1) * perPage + 1;
  const last = Math.min(page * perPage, total);
  const btn = cls.btnSecondary.replace("px-4 h-10", "px-3 h-9");
  return (
    <nav className="flex flex-wrap items-center justify-between gap-3 font-body text-body-sm" aria-label="Pages">
      <span className="text-on-surface-variant tabular-nums" aria-live="polite">
        {first}–{last} of {total}
      </span>
      <span className="flex flex-wrap items-center gap-2">
        {onPerPage && (
          <label className="flex items-center gap-2 text-on-surface-variant">
            Rows
            <select
              value={perPage}
              onChange={(e) => onPerPage(Number(e.target.value))}
              className="h-9 rounded-lg border border-outline-variant bg-surface-container-lowest px-2 text-on-surface"
            >
              {pageSizes.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" className={btn} disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft className="size-4" aria-hidden="true" />
          Previous
        </button>
        <span className="tabular-nums text-on-surface-variant">
          Page {Math.min(page, pages)} of {pages}
        </span>
        <button type="button" className={btn} disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
          <ChevronRight className="size-4" aria-hidden="true" />
        </button>
      </span>
    </nav>
  );
}
