"use client";

import Link from "next/link";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useMemo } from "react";
import { X } from "lucide-react";
import { adminApi, errorMessage } from "@/lib/api";
import { money } from "@/lib/format";
import type { AdminOrderRow, VendorOrderStatus } from "@/lib/types";
import { Notice } from "../ui";
import { AdminHeader, StatusBadge, statusLabel, useVendor } from "./admin-shell";
import { DataTable, Pagination } from "./list/data-table";
import { DateFilter, FilterSelect, SearchInput } from "./list/search-input";
import { useListParams } from "./list/use-list-params";
import { adminKeys } from "./query-keys";
import { VendorFilter } from "./vendor-filter";

const tabs: (VendorOrderStatus | "all")[] = ["all", "pending", "out_for_delivery", "collected", "cancelled"];
const filters = ["status", "vendor_id", "from", "to"] as const;
const sorts = [
  { value: "-created_at", label: "Newest first" },
  { value: "created_at", label: "Oldest first" },
  { value: "-total", label: "Highest total" },
  { value: "total", label: "Lowest total" },
  { value: "customer", label: "Customer A–Z" },
  { value: "-number", label: "Order number" },
];
const placed = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** One vendor's orders. */
export function OrdersView() {
  const vendor = useVendor();
  return <OrdersScreen vendorId={vendor.id} />;
}

/** Super admins: every vendor's orders. Opening one edits it as TINGO admin (audited). */
export function PlatformOrdersView() {
  return <OrdersScreen />;
}

function orderHref(o: AdminOrderRow, platform: boolean) {
  return platform ? `/admin/platform/v/${o.vendor_id}/orders/${o.id}` : `/admin/orders/${o.id}`;
}

const col = createColumnHelper<AdminOrderRow>();

function OrdersScreen({ vendorId }: { vendorId?: string }) {
  const platform = !vendorId;
  const lp = useListParams({ defaultSort: "-created_at", filters });
  const status = (lp.filters.status ?? "all") as VendorOrderStatus | "all";
  const params = lp.params as typeof lp.params & { status?: VendorOrderStatus };

  const query = useQuery({
    queryKey: vendorId ? adminKeys.vendorList(vendorId, "orders", params) : adminKeys.platform("orders", params),
    queryFn: () => (vendorId ? adminApi.orders(vendorId, params) : adminApi.platform.orders(params)),
    placeholderData: keepPreviousData,
  });
  const data = query.data;

  const columns = useMemo(
    () => [
      col.accessor("number", {
        id: "number",
        header: "Order",
        enableSorting: true,
        cell: (c) => (
          <Link href={orderHref(c.row.original, platform)} className="font-mono text-mono-md text-primary hover:underline">
            #{c.getValue()}
          </Link>
        ),
        meta: { descFirst: true },
      }),
      col.accessor("customer_name", {
        id: "customer",
        header: "Customer",
        enableSorting: true,
        cell: (c) => (
          <>
            {c.getValue()}
            <span className="block text-body-sm text-on-surface-variant">{c.row.original.email ?? c.row.original.phone}</span>
          </>
        ),
      }),
      col.accessor("vendor_name", {
        header: "Vendor",
        cell: (c) => (
          <>
            {c.getValue()}
            <span className="block text-body-sm text-on-surface-variant">
              {c.row.original.item_count} {c.row.original.item_count === 1 ? "item" : "items"}
            </span>
          </>
        ),
      }),
      col.accessor("created_at", {
        id: "created_at",
        header: "Placed",
        enableSorting: true,
        cell: (c) => <span className="text-body-sm whitespace-nowrap">{placed.format(new Date(c.getValue()))}</span>,
        meta: { descFirst: true },
      }),
      col.accessor("status", { header: "Status", cell: (c) => <StatusBadge status={c.getValue()} /> }),
      col.accessor("total_cents", {
        id: "total",
        header: "COD total",
        enableSorting: true,
        cell: (c) => <span className="font-mono text-mono-md tabular-nums">{money(c.getValue(), c.row.original.currency)}</span>,
        meta: { align: "right", descFirst: true },
      }),
    ],
    [platform],
  );

  const filtered = !!(lp.q || lp.filters.from || lp.filters.to || lp.filters.vendor_id);
  const empty = `No orders${status === "all" ? (filtered ? "" : " yet") : ` with status “${statusLabel[status]}”`}${lp.q ? ` matching “${lp.q}”` : ""}${lp.filters.from || lp.filters.to ? " in these dates" : ""}.`;

  return (
    <>
      <AdminHeader title={platform ? "All orders" : "Orders"}>
        <span className="hidden sm:inline-flex rounded-lg border border-outline-variant px-3 h-8 items-center font-body text-label-md">
          Cash on Delivery only
        </span>
      </AdminHeader>
      <div className="p-4 md:p-8 flex flex-col gap-4">
        <div className="flex gap-2 overflow-x-auto no-scrollbar" role="tablist" aria-label="Filter by status">
          {tabs.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={status === t}
              onClick={() => lp.set({ status: t === "all" ? undefined : t })}
              className={`shrink-0 rounded-full border px-4 h-9 font-body text-label-md font-semibold ${
                status === t ? "border-primary text-primary bg-primary/10" : "border-outline-variant text-on-surface hover:bg-surface-container-low"
              }`}
            >
              {t === "all" ? "All" : statusLabel[t]} ({data?.counts[t] ?? 0})
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput value={lp.q} onChange={(q) => lp.set({ q })} label="Search orders" placeholder="Order #, customer, email or phone…" className="w-full sm:w-72" />
          {platform && <VendorFilter value={lp.filters.vendor_id ?? ""} onChange={(v) => lp.set({ vendor_id: v })} />}
          <DateFilter id="from" label="From" value={lp.filters.from ?? ""} onChange={(v) => lp.set({ from: v })} />
          <DateFilter id="to" label="To" value={lp.filters.to ?? ""} onChange={(v) => lp.set({ to: v })} />
          <FilterSelect id="order-sort" label="Sort" value={lp.sort} onChange={(v) => lp.set({ sort: v })} className="md:hidden">
            {sorts.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </FilterSelect>
          {filtered && (
            <button
              type="button"
              onClick={() => lp.set({ q: undefined, vendor_id: undefined, from: undefined, to: undefined })}
              className="inline-flex items-center gap-1 h-9 px-3 rounded-lg font-body text-label-md font-semibold text-primary hover:bg-primary/10"
            >
              <X className="size-4" aria-hidden="true" />
              Clear filters
            </button>
          )}
        </div>
        {platform && <p className="font-body text-body-sm text-on-surface-variant">Open an order to update it. Your changes are logged.</p>}

        {query.isError && <Notice>{errorMessage(query.error)}</Notice>}

        <DataTable
          columns={columns}
          data={data?.items}
          sort={lp.sort}
          onSort={(sort) => lp.set({ sort })}
          loading={query.isFetching}
          empty={empty}
          getRowId={(o) => o.id}
          minWidth={860}
          caption="Orders"
          card={(o) => (
            <Link
              href={orderHref(o, platform)}
              className="block w-full rounded-xl border border-outline-variant bg-surface-container-lowest p-4 font-body text-body-md hover:border-primary"
            >
              <span className="flex items-center justify-between gap-2">
                <span className="font-mono text-mono-md text-primary">#{o.number}</span>
                <StatusBadge status={o.status} />
              </span>
              <span className="mt-2 flex items-end justify-between gap-2">
                <span className="min-w-0">
                  <span className="block truncate">{o.customer_name}</span>
                  <span className="block text-body-sm text-on-surface-variant truncate">
                    {o.vendor_name} · {o.item_count} {o.item_count === 1 ? "item" : "items"}
                  </span>
                </span>
                <span className="font-mono text-mono-md tabular-nums">{money(o.total_cents, o.currency)}</span>
              </span>
            </Link>
          )}
        />
        {data && <Pagination page={data.page} perPage={data.per_page} total={data.total} onPage={(page) => lp.set({ page })} onPerPage={(per_page) => lp.set({ per_page })} />}
      </div>
    </>
  );
}
