"use client";

import { Combobox } from "@base-ui/react/combobox";
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef, type ColumnMeta, type RowData, type SortingState } from "@tanstack/react-table";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button, IconButton } from "./button";
import { Card } from "./card";
import { CheckboxOnly } from "./choice";
import { Menu } from "./combobox";
import { cx } from "./cx";
import { ArrowDown, ArrowLeft2, ArrowRight2 } from "./icons";
import { Select } from "./select";
import { Skeleton } from "./spinner";

declare module "@tanstack/react-table" {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the generics must match the library's declaration
  interface ColumnMeta<TData extends RowData, TValue> {
    /** Right-align numbers. The last column always is. */
    align?: "right";
    /** Classes for this column's cells. */
    className?: string;
    /** A first click sorts descending (dates, money, counts). */
    descFirst?: boolean;
    /** Only for the last column, a row's actions: it stays in view while the others scroll under it. */
    pin?: "right";
  }
}

/** "-created_at" ⇄ TanStack's sorting state. */
function toSorting(sort: string): SortingState {
  return sort ? [{ id: sort.replace(/^-/, ""), desc: sort.startsWith("-") }] : [];
}

/** The look of a text button in or above a table, for `<Button variant="bare">`: "Clear filters", "Try again". */
export const tableAction = "h-8 shrink-0 cursor-pointer rounded-sm px-2 text-body-1 font-semibold whitespace-nowrap text-link hover:bg-primary-subtle focus-ring";

// Cells have their own background, so a pinned one covers what scrolls under it.
const th = "border-b-2 border-divider bg-surface-raised py-3.5 text-caption-1 font-normal uppercase text-placeholder last:text-right";
const td = "border-b border-divider py-3.5 align-middle transition-colors duration-150 motion-reduce:transition-none last:text-right";
const selectCell = "w-px pl-2 pr-1 text-left";
const pinned = "sticky right-0 z-1";
const pinnedEdge = "shadow-[inset_2px_0_2px_-2px_var(--border-control)]";

/**
 * A server-sorted, server-paged table (TanStack Table, manual mode). A
 * column sorts when it has enableSorting and its id is an API sort field.
 * With `card`, phones get one card per row instead of the table.
 * It has no box of its own: put it in a Card with its toolbar and Pagination, 12px apart.
 */
export function DataTable<T>({
  columns,
  data,
  sort,
  onSort,
  loading,
  empty,
  error,
  onRetry,
  card,
  getRowId,
  minWidth = 720,
  caption,
  selected = [],
  onSelectedChange,
  bulkActions,
  rowName,
}: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- column value types differ per column
  columns: ColumnDef<T, any>[];
  data: T[] | undefined;
  sort?: string;
  onSort?: (sort: string) => void;
  loading?: boolean;
  empty: ReactNode;
  /** Why the rows could not be loaded, and what to do. Rows that are already there stay. */
  error?: string;
  onRetry?: () => void;
  card?: (row: T) => ReactNode;
  getRowId?: (row: T) => string;
  minWidth?: number;
  caption?: string;
  /** Ids (getRowId) of the selected rows, those on other pages too. */
  selected?: string[];
  /** Turns selection on: a checkbox per row, and a bar above the table while something is selected. Not on phones with `card`. */
  onSelectedChange?: (ids: string[]) => void;
  /** Tertiary small buttons that act on every selected row. Clear the selection once one succeeds. */
  bulkActions?: ReactNode;
  /** Names a row's checkbox: "Select Ada Example". */
  rowName?: (row: T) => string;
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
  const leaves = table.getVisibleLeafColumns();
  const hasPin = leaves.at(-1)?.columnDef.meta?.pin === "right";

  const scroller = useRef<HTMLDivElement>(null);
  const [under, setUnder] = useState(false); // something is hidden beneath the pinned column
  useEffect(() => {
    const el = scroller.current;
    if (!hasPin || !el?.firstElementChild) return;
    const check = () => setUnder(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
    const sizes = new ResizeObserver(check);
    sizes.observe(el);
    sizes.observe(el.firstElementChild);
    el.addEventListener("scroll", check, { passive: true });
    return () => {
      sizes.disconnect();
      el.removeEventListener("scroll", check);
    };
  }, [hasPin]);

  const bar = useRef<HTMLDivElement>(null);
  const none = selected.length === 0;
  useEffect(() => {
    // The bar goes away with the button that was just pressed in it: keep the keyboard's place.
    if (none && bar.current?.contains(document.activeElement)) scroller.current?.focus();
  }, [none]);

  function toggle(id: string, descFirst: boolean) {
    if (!onSort) return;
    const current = toSorting(sort ?? "")[0];
    const desc = current?.id === id ? !current.desc : descFirst;
    onSort(desc ? `-${id}` : id);
  }

  const rows = table.getRowModel().rows;
  const onPage = rows.filter((r) => selected.includes(r.id)).length;
  function togglePage() {
    const ids = rows.map((r) => r.id);
    onSelectedChange?.(onPage ? selected.filter((id) => !ids.includes(id)) : [...selected, ...ids]);
  }

  const busy = loading && !data;
  const message = error ? (
    <>
      Couldn&apos;t load this list. {error}{" "}
      {onRetry && (
        <Button variant="bare" className={tableAction} onClick={onRetry}>
          Try again
        </Button>
      )}
    </>
  ) : (
    rows.length === 0 && empty
  );
  const side = (meta: ColumnMeta<T, unknown> | undefined) => (meta?.align === "right" ? "px-2 text-right" : "px-2 text-left");

  return (
    <div className="min-w-0 font-sans text-body-1 text-body">
      {card && (
        <ul className="flex flex-col gap-3 md:hidden" aria-busy={loading}>
          {busy && (
            <li>
              <Skeleton className="h-24" />
            </li>
          )}
          {!busy && message && (
            <Card as="li" compact className="text-center text-muted">
              {message}
            </Card>
          )}
          {rows.map((r) => (
            <li key={r.id}>{card(r.original)}</li>
          ))}
        </ul>
      )}
      <div className={card && "max-md:hidden"}>
        {onSelectedChange && (
          // It slides open, so the rows move down instead of jumping.
          <div
            ref={bar}
            className={cx("grid transition-[grid-template-rows,margin,opacity,visibility] duration-250 motion-reduce:transition-none", none ? "invisible grid-rows-[0fr] opacity-0" : "mb-3 grid-rows-[1fr]")}
          >
            <div className="min-h-0 overflow-hidden rounded-lg bg-surface-muted">
              <div className="flex flex-wrap items-center gap-1 px-2 py-1">
                {bulkActions}
                <Button variant="tertiary" size="sm" onClick={() => onSelectedChange([])}>
                  Clear selection
                </Button>
                <span role="status" className="ml-auto px-1 text-muted">
                  {!none && `${selected.length} selected`}
                </span>
              </div>
            </div>
          </div>
        )}
        <div
          ref={scroller}
          tabIndex={0}
          role="region"
          aria-label={`${caption ?? "Table"}, scrolls sideways`}
          aria-busy={loading}
          className={cx(
            "@container relative overflow-x-auto overscroll-x-contain pb-3 focus-ring",
            "[scrollbar-width:thin] [scrollbar-color:color-mix(in_srgb,var(--text-heading)_20%,transparent)_transparent]",
            loading && !!data && "opacity-60 transition-opacity",
          )}
        >
          <table className="w-full border-separate border-spacing-0 whitespace-nowrap" style={{ minWidth }}>
            {caption && <caption className="sr-only">{caption}</caption>}
            <thead>
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id}>
                  {onSelectedChange && (
                    <th scope="col" className={cx(th, selectCell)}>
                      <CheckboxOnly
                        aria-label="Select all on this page"
                        checked={onPage > 0 && onPage === rows.length}
                        indeterminate={onPage > 0 && onPage < rows.length}
                        disabled={rows.length === 0}
                        onChange={togglePage}
                        className="align-middle"
                      />
                      {!none && <span className="ml-1.5 text-caption-2 text-primary-hover">[{selected.length}]</span>}
                    </th>
                  )}
                  {hg.headers.map((h) => {
                    const meta = h.column.columnDef.meta;
                    const sorted = h.column.getIsSorted();
                    const label = h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext());
                    return (
                      <th
                        key={h.id}
                        scope="col"
                        aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                        className={cx(
                          th,
                          side(meta),
                          meta?.pin && pinned,
                          meta?.pin && (under ? "shadow-[inset_2px_0_2px_-2px_var(--border-control),-6px_-3px_16px_-2px_var(--pin-shadow)]" : pinnedEdge),
                        )}
                      >
                        {h.column.getCanSort() && onSort ? (
                          <button
                            type="button"
                            onClick={() => toggle(h.column.id, !!meta?.descFirst)}
                            className={cx("inline-flex cursor-pointer items-center gap-1 rounded-sm align-bottom uppercase hover:text-body focus-visible:text-body focus-ring", meta?.align === "right" && "flex-row-reverse")}
                          >
                            {label}
                            <ArrowDown
                              className={cx("size-3.5 transition-transform duration-150 motion-reduce:transition-none [&_path]:stroke-2", sorted === "asc" && "rotate-180", !sorted && "opacity-30")}
                              aria-hidden="true"
                            />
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
                  <tr key={i}>
                    {onSelectedChange && (
                      <td className={cx(td, selectCell, "bg-surface-raised")}>
                        <Skeleton className="size-4" />
                      </td>
                    )}
                    {leaves.map((c, n) => (
                      <td key={c.id} className={cx(td, "bg-surface-raised px-2")}>
                        <Skeleton className={cx("h-4", n === 0 ? "w-36" : "w-16", (n === leaves.length - 1 || c.columnDef.meta?.align === "right") && "ml-auto")} />
                      </td>
                    ))}
                  </tr>
                ))}
              {!busy && message && (
                <tr>
                  <td colSpan={leaves.length + (onSelectedChange ? 1 : 0)} className="border-b border-divider bg-surface-raised p-2">
                    {/* As wide as what is in view, so it is in the middle there even when the table is wider. */}
                    <div className="sticky left-2 grid min-h-20 w-[calc(100cqw-1rem)] place-content-center text-center whitespace-normal text-muted">
                      <div>{message}</div>
                    </div>
                  </td>
                </tr>
              )}
              {rows.map((r) => {
                const isSelected = !!onSelectedChange && selected.includes(r.id);
                const fill = isSelected ? "bg-primary-subtle" : "bg-surface-raised group-hover/row:bg-surface-muted";
                return (
                  <tr key={r.id} className="group/row">
                    {onSelectedChange && (
                      <td className={cx(td, selectCell, fill)}>
                        <CheckboxOnly
                          aria-label={`Select ${rowName?.(r.original) ?? `row ${r.index + 1}`}`}
                          checked={isSelected}
                          onChange={(on) => onSelectedChange(on ? [...selected, r.id] : selected.filter((id) => id !== r.id))}
                          className="align-middle"
                        />
                      </td>
                    )}
                    {r.getVisibleCells().map((cell) => {
                      const meta = cell.column.columnDef.meta;
                      return (
                        <td
                          key={cell.id}
                          className={cx(
                            td,
                            side(meta),
                            fill,
                            meta?.className,
                            meta?.pin && pinned,
                            meta?.pin && (under ? "shadow-[inset_2px_0_2px_-2px_var(--border-control),-6px_8px_16px_-2px_var(--pin-shadow)]" : pinnedEdge),
                          )}
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

const pageSizes = [25, 50, 100];

const range = (page: number, perPage: number, total: number) => `${(page - 1) * perPage + 1}–${Math.min(page * perPage, total)}`;

/** Under every list with rows: page size, "1–25 of 132", previous and next. Pressing the count opens the list of pages. */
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
  const sizeId = useId();
  if (total === 0) return null;
  const pages = Math.ceil(total / perPage);
  // Past the end: the last row of the last page was just deleted, or an old link.
  const count = page > pages ? `0 of ${total}` : `${range(page, perPage, total)} of ${total}`;
  return (
    <nav className="flex flex-wrap items-center justify-end gap-x-5 gap-y-2 pt-1 font-sans text-body-1 text-body" aria-label="Pages">
      {onPerPage && (
        <span className="flex items-center gap-2">
          <span id={sizeId}>Rows per page</span>
          <Select
            aria-labelledby={sizeId}
            value={String(perPage)}
            display={perPage}
            onChange={(n) => onPerPage(Number(n))}
            options={pageSizes.map((n) => ({ value: String(n), label: String(n) }))}
          />
        </span>
      )}
      <span className="flex items-center gap-1">
        <span className="sr-only" aria-live="polite">{count}</span>
        {pages > 1 ? <PageMenu count={count} page={page} pages={pages} perPage={perPage} total={total} onPage={onPage} /> : <span className="px-3 whitespace-nowrap tabular-nums" aria-hidden="true">{count}</span>}
        <IconButton label="Previous page" icon={ArrowLeft2} disabled={page <= 1} onClick={() => onPage(Math.min(page - 1, pages))} />
        <IconButton label="Next page" icon={ArrowRight2} disabled={page >= pages} onClick={() => onPage(page + 1)} />
      </span>
    </nav>
  );
}

/** The count; opens the pages, each with its rows. Typing a number finds that page. */
function PageMenu({ count, page, pages, perPage, total, onPage }: { count: string; page: number; pages: number; perPage: number; total: number; onPage: (page: number) => void }) {
  // shortcut: the first 500 pages; let the box take any number when a list gets longer than that.
  const items = Array.from({ length: Math.min(pages, 500) }, (_, i) => ({ value: String(i + 1), label: `Page ${i + 1}`, note: range(i + 1, perPage, total) }));
  return (
    <Combobox.Root items={items} value={items[page - 1] ?? null} onValueChange={(o) => o && onPage(Number(o.value))} isItemEqualToValue={(a, b) => a.value === b.value} autoHighlight>
      <Combobox.Trigger aria-label={`${count}, choose a page`} className="h-8 cursor-pointer rounded-sm px-3 whitespace-nowrap tabular-nums transition-colors duration-150 hover:bg-tint-hover aria-expanded:bg-tint-hover focus-ring">
        {count}
      </Combobox.Trigger>
      <Menu
        search="Go to page"
        className="w-52"
        row={(o) => (
          <span className="flex w-full justify-between gap-4 tabular-nums">
            {o.label}
            <span className="text-muted">{o.note}</span>
          </span>
        )}
      />
    </Combobox.Root>
  );
}
