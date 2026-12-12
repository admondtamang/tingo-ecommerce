"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { adminApi, errorMessage } from "@/lib/api";
import { money } from "@/lib/format";
import type { AdminOrderList, AdminOrderRow, VendorOrderStatus } from "@/lib/types";
import { Notice } from "../ui";
import { AdminHeader, StatusBadge, statusLabel, useActAs, useVendor, useOnUnauthorized } from "./admin-shell";
import { VendorFilter } from "./vendor-filter";

const tabs: (VendorOrderStatus | "all")[] = ["all", "pending", "out_for_delivery", "collected", "cancelled"];

/** One vendor's orders. */
export function OrdersView() {
  const vendor = useVendor();
  return <OrdersScreen vendorId={vendor.id} />;
}

/** Super admins: every vendor's orders, read-only. Opening one acts as its vendor. */
export function PlatformOrdersView() {
  return <OrdersScreen />;
}

/** Opens an order: a link on vendor screens, "act as its vendor" on the platform list. */
function OrderLink({ order, platform, className, children }: { order: AdminOrderRow; platform: boolean; className: string; children: React.ReactNode }) {
  const actAs = useActAs();
  if (!platform) {
    return (
      <Link href={`/admin/orders/${order.id}`} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <button
      type="button"
      onClick={() => actAs(order.vendor_id, `/admin/orders/${order.id}`)}
      title={`Open as ${order.vendor_name} (logged)`}
      className={`${className} text-left`}
    >
      {children}
    </button>
  );
}

function OrdersScreen({ vendorId }: { vendorId?: string }) {
  const platform = !vendorId;
  const [vendorFilter, setVendorFilter] = useState("");
  const onUnauthorized = useOnUnauthorized();
  const [status, setStatus] = useState<VendorOrderStatus | "all">("all");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [data, setData] = useState<AdminOrderList | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  // Debounce the search box so typing does not fire a request per key.
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let alive = true;
    const opts = { status: status === "all" ? undefined : status, q: q || undefined };
    (vendorId ? adminApi.orders(vendorId, opts) : adminApi.platform.orders({ ...opts, vendor_id: vendorFilter || undefined }))
      .then((d) => {
        if (!alive) return;
        setData(d);
        setFailure(null);
      })
      .catch((err) => alive && !onUnauthorized(err) && setFailure(errorMessage(err)));
    return () => {
      alive = false;
    };
  }, [vendorId, vendorFilter, status, q, onUnauthorized]);

  return (
    <>
      <AdminHeader title={platform ? "All orders" : "Orders"}>
        <span className="hidden sm:inline-flex rounded-lg border border-outline-variant px-3 h-8 items-center font-body text-label-md">
          Cash on Delivery only
        </span>
      </AdminHeader>
      <div className="p-4 md:p-8 flex flex-col gap-5">
        <div className={`flex flex-col ${platform ? "" : "lg:flex-row lg:items-center"} justify-between gap-3`}>
          <div className="flex gap-2 overflow-x-auto no-scrollbar" role="tablist" aria-label="Filter by status">
            {tabs.map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={status === t}
                onClick={() => setStatus(t)}
                className={`shrink-0 rounded-full border px-4 h-9 font-body text-label-md font-semibold ${
                  status === t ? "border-primary text-primary bg-primary/10" : "border-outline-variant text-on-surface hover:bg-surface-container-low"
                }`}
              >
                {t === "all" ? "All" : statusLabel[t]} ({data?.counts[t] ?? 0})
              </button>
            ))}
          </div>
          <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
          {platform && <VendorFilter value={vendorFilter} onChange={setVendorFilter} />}
          <label className="relative lg:w-72">
            <span className="sr-only">Search orders</span>
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-on-surface-variant" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order # or customer…"
              className="w-full h-10 rounded-lg border border-outline-variant bg-surface-container-lowest pl-9 pr-3 font-body text-body-md focus:outline-none focus:border-primary"
            />
          </label>
          </div>
        </div>
        {platform && (
          <p className="-mt-2 font-body text-body-sm text-on-surface-variant">Read-only. Opening an order acts as its vendor; changes are logged.</p>
        )}

        {failure && <Notice>{failure}</Notice>}

        {/* Phones: one card per order, so status and total stay visible. */}
        <ul className="md:hidden flex flex-col gap-3">
          {data === null && !failure && <li className="h-24 rounded-xl bg-surface-container animate-pulse" />}
          {data?.orders.length === 0 && (
            <li className="rounded-xl border border-outline-variant bg-surface-container-lowest px-4 py-8 text-center font-body text-on-surface-variant">
              No orders{q && ` matching “${q}”`}.
            </li>
          )}
          {data?.orders.map((o) => (
            <li key={o.id}>
              <OrderLink
                order={o}
                platform={platform}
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
                  <span className="font-mono text-mono-md tabular-nums">{money(o.total_cents)}</span>
                </span>
              </OrderLink>
            </li>
          ))}
        </ul>

        <div className="hidden md:block rounded-xl border border-outline-variant bg-surface-container-lowest overflow-x-auto">
          <table className="w-full min-w-[720px] font-body text-body-md">
            <thead className="bg-surface-container-low text-left text-label-md text-on-surface-variant">
              <tr>
                <th className="px-6 py-3 font-semibold">Order</th>
                <th className="px-4 py-3 font-semibold">Customer</th>
                <th className="px-4 py-3 font-semibold">Vendor</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-6 py-3 font-semibold text-right">COD total</th>
              </tr>
            </thead>
            <tbody>
              {data === null && !failure && (
                <tr>
                  <td colSpan={5} className="px-6 py-10 text-center text-on-surface-variant">
                    Loading…
                  </td>
                </tr>
              )}
              {data?.orders.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-6 py-10 text-center text-on-surface-variant">
                    No orders {status === "all" ? "yet" : `with status “${statusLabel[status]}”`}
                    {q && ` matching “${q}”`}.
                  </td>
                </tr>
              )}
              {data?.orders.map((o) => (
                <tr key={o.id} className="border-t border-outline-variant hover:bg-surface-container-low/60">
                  <td className="px-6 py-4">
                    <OrderLink order={o} platform={platform} className="font-mono text-mono-md text-primary hover:underline">
                      #{o.number}
                    </OrderLink>
                    <span className="block text-body-sm text-on-surface-variant">
                      {new Date(o.created_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                    </span>
                  </td>
                  <td className="px-4 py-4">
                    {o.customer_name}
                    <span className="block text-body-sm text-on-surface-variant">{o.email ?? o.phone}</span>
                  </td>
                  <td className="px-4 py-4">
                    {o.vendor_name}
                    <span className="block text-body-sm text-on-surface-variant">
                      {o.item_count} {o.item_count === 1 ? "item" : "items"}
                    </span>
                  </td>
                  <td className="px-4 py-4">
                    <StatusBadge status={o.status} />
                  </td>
                  <td className="px-6 py-4 text-right font-mono text-mono-md tabular-nums">{money(o.total_cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
