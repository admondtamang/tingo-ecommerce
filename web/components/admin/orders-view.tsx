"use client";

import Link from "next/link";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useMemo } from "react";
import { Badge } from "@/components/ds/badge";
import { DataTable, Pagination } from "@/components/ds/data-table";
import { DateRangeFilter } from "@/components/ds/date-picker";
import { TabPill } from "@/components/ds/tab-pill";
import { SearchInput, TableToolbar } from "@/components/ds/table-toolbar";
import { adminApi, errorMessage } from "@/lib/api";
import { money } from "@/lib/format";
import type { AdminOrderRow, VendorOrderStatus } from "@/lib/types";
import { AdminHeader, StatusBadge, statusLabel, useVendor } from "./admin-shell";
import { AdminPage, ListBox, SortSelect } from "./common";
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
          <Link href={orderHref(c.row.original, platform)} className="rounded-xs font-semibold text-link tabular-nums underline-offset-5 hover:underline focus-ring">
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
            <span className="block text-muted">{c.row.original.email ?? c.row.original.phone}</span>
          </>
        ),
      }),
      col.accessor("vendor_name", {
        header: "Vendor",
        cell: (c) => (
          <>
            {c.getValue()}
            <span className="block text-muted">
              {c.row.original.item_count} {c.row.original.item_count === 1 ? "item" : "items"}
            </span>
          </>
        ),
      }),
      col.accessor("created_at", {
        id: "created_at",
        header: "Placed",
        enableSorting: true,
        cell: (c) => placed.format(new Date(c.getValue())),
        meta: { descFirst: true },
      }),
      col.accessor("status", { header: "Status", cell: (c) => <StatusBadge status={c.getValue()} /> }),
      col.accessor("total_cents", {
        id: "total",
        header: "COD total",
        enableSorting: true,
        cell: (c) => <span className="text-heading tabular-nums">{money(c.getValue(), c.row.original.currency)}</span>,
        meta: { align: "right", descFirst: true },
      }),
    ],
    [platform],
  );

  const { q } = lp;
  const { vendor_id = "", from = "", to = "" } = lp.filters;
  const filtered = !!(vendor_id || from || to);
  const empty = `No orders${status === "all" ? (filtered || q ? "" : " yet") : ` with status “${statusLabel[status]}”`}${q ? ` matching “${q}”` : ""}${from || to ? " in these dates" : ""}.`;

  return (
    <>
      <AdminHeader title={platform ? "All orders" : "Orders"}>
        <span className="max-sm:hidden">
          <Badge variant="outline" size="md">Cash on Delivery only</Badge>
        </span>
      </AdminHeader>
      <AdminPage>
        {platform && <p className="text-muted">Open an order to update it. Your changes are logged.</p>}
        <ListBox>
          <TabPill
            label="Filter by status"
            value={status}
            onChange={(t) => lp.set({ status: t === "all" ? undefined : t })}
            tabs={tabs.map((t) => ({ value: t, label: `${t === "all" ? "All" : statusLabel[t]} (${data?.counts[t] ?? 0})` }))}
          >
            <div className="flex flex-col gap-3">
              <TableToolbar
                search={<SearchInput value={q} onChange={(q) => lp.set({ q })} label="Search orders" placeholder="Order #, name, email, phone" />}
                onClear={filtered ? () => lp.set({ q: undefined, vendor_id: undefined, from: undefined, to: undefined }) : undefined}
              >
                {platform && <VendorFilter value={vendor_id} onChange={(v) => lp.set({ vendor_id: v })} />}
                <DateRangeFilter label="Placed" from={from} to={to} onChange={(days) => lp.set(days)} />
                <SortSelect id="order-sort" lp={lp} options={sorts} />
              </TableToolbar>
              <DataTable
                columns={columns}
                data={data?.items}
                sort={lp.sort}
                onSort={(sort) => lp.set({ sort })}
                loading={query.isFetching}
                empty={empty}
                error={query.isError ? errorMessage(query.error) : undefined}
                onRetry={() => query.refetch()}
                getRowId={(o) => o.id}
                minWidth={860}
                caption="Orders"
                card={(o) => <OrderCard order={o} href={orderHref(o, platform)} />}
              />
              {data && <Pagination page={data.page} perPage={data.per_page} total={data.total} onPage={(page) => lp.set({ page })} onPerPage={(per_page) => lp.set({ per_page })} />}
            </div>
          </TabPill>
        </ListBox>
      </AdminPage>
    </>
  );
}

/** One order of the list, on phones. */
function OrderCard({ order: o, href }: { order: AdminOrderRow; href: string }) {
  return (
    <Link href={href} className="block rounded-xl border border-divider bg-surface-raised p-4 hover:border-control-hover focus-ring">
      <span className="flex items-center justify-between gap-2">
        <span className="font-semibold text-link tabular-nums">#{o.number}</span>
        <StatusBadge status={o.status} />
      </span>
      <span className="mt-2 flex items-end justify-between gap-2">
        <span className="min-w-0">
          <span className="block truncate text-heading">{o.customer_name}</span>
          <span className="block truncate text-muted">
            {o.vendor_name} · {o.item_count} {o.item_count === 1 ? "item" : "items"}
          </span>
        </span>
        <span className="text-heading tabular-nums">{money(o.total_cents, o.currency)}</span>
      </span>
    </Link>
  );
}
