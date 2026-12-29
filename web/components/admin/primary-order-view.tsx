"use client";

import Link from "next/link";
import { use } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ds/card";
import { InlineAlert } from "@/components/ds/inline-alert";
import { Skeleton } from "@/components/ds/spinner";
import { adminApi, errorMessage } from "@/lib/api";
import { addressLines, carrierName, money, sameBilling, shippingMethodLabel } from "@/lib/format";
import type { AdminOrderDetail, Order } from "@/lib/types";
import { ItemRow } from "../item-row";
import { TotalsList } from "../order-summary";
import { AdminHeader, StatusBadge } from "./admin-shell";
import { AdminPage } from "./common";
import { adminKeys } from "./query-keys";

const textLink = "rounded-xs text-link underline-offset-5 hover:underline focus-ring";

/** Super admins only: 404 for vendors, 403 while acting as one. */
function usePrimaryOrder(number: string) {
  return useQuery({ queryKey: adminKeys.platform("order", { number }), queryFn: () => adminApi.platform.order(number) });
}

/** The whole order: what the customer bought from every vendor. Read-only; each package has its own page. */
export function PrimaryOrderView({ params }: { params: Promise<{ number: string }> }) {
  const { number } = use(params);
  const query = usePrimaryOrder(number);
  const order = query.data;
  return (
    <>
      <AdminHeader title={`#${number}`} crumbs={[{ href: "/admin/platform/orders", label: "All orders" }]} />
      <AdminPage narrow>
        {query.isError && <InlineAlert tone="error" live>{errorMessage(query.error)}</InlineAlert>}
        {query.isPending && <Skeleton className="h-80" />}
        {order && (
          <div className="grid items-start gap-4 lg:grid-cols-[1fr_320px]">
            <div className="flex min-w-0 flex-col gap-4">
              <Card as="section" className="flex flex-col gap-2">
                <h2 className="text-h6">Packages</h2>
                <p className="text-muted">One per vendor. Open a package to change its status or tracking; each vendor collects its own cash.</p>
                <PackageList order={order} />
              </Card>
              <Card as="section" className="flex flex-col gap-4">
                <h2 className="text-h6">Items</h2>
                <ul className="flex flex-col gap-4">
                  {order.items.map((it) => (
                    <ItemRow
                      key={it.sku}
                      image={it.image_url}
                      title={it.title}
                      note={
                        <>
                          {it.color} · Size {it.size} · {it.sku}
                          <span className="block">{it.vendor.name}</span>
                          <span className="block tabular-nums">
                            {it.quantity} × {money(it.unit_price, order.totals.currency)}
                          </span>
                        </>
                      }
                      price={money(it.line_total, order.totals.currency)}
                    />
                  ))}
                </ul>
                <div className="border-t border-divider pt-4">
                  <TotalsList totals={order.totals} couponCode={order.coupon_code} />
                </div>
              </Card>
            </div>
            <aside className="flex min-w-0 flex-col gap-4">
              <Card as="section" className="flex flex-col gap-1">
                <h2 className="mb-1 text-h6">Payment</h2>
                <p>{paymentText(order)}</p>
              </Card>
              <CustomerCard order={order} />
            </aside>
          </div>
        )}
      </AdminPage>
    </>
  );
}

function paymentText(o: Order): string {
  if (o.vendor_orders.every((v) => v.status === "cancelled")) return "Nothing to pay: every package was cancelled";
  return o.payment_status === "collected" ? "Paid in cash" : "Cash on delivery, not all collected yet";
}

/** On a package's page: its primary order and the packages next to it. */
export function RelatedPackages({ number, current, href }: { number: string; current: string; href: string }) {
  const query = usePrimaryOrder(number);
  return (
    <Card as="section" className="flex flex-col gap-2">
      <h2 className="text-h6">Primary order</h2>
      <Link href={href} className={`self-start font-semibold tabular-nums ${textLink}`}>
        #{number}
      </Link>
      {query.isError && <InlineAlert tone="error" live>{errorMessage(query.error)}</InlineAlert>}
      {query.data && <PackageList order={query.data} current={current} />}
    </Card>
  );
}

function PackageList({ order, current }: { order: Order; current?: string }) {
  return (
    <ul className="flex flex-col divide-y divide-divider">
      {order.vendor_orders.map((v) => {
        const items = order.items.reduce((n, i) => (i.vendor.id === v.vendor.id ? n + i.quantity : n), 0);
        return (
          <li key={v.id} className="flex flex-col gap-1 py-3 last:pb-0">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              {v.id === current ? (
                <span className="font-semibold text-heading" aria-current="true">
                  {v.vendor.name} <span className="font-normal text-muted">(this package)</span>
                </span>
              ) : (
                <Link href={`/admin/platform/v/${v.vendor.id}/orders/${v.id}`} className={`font-semibold ${textLink}`}>
                  {v.vendor.name}
                </Link>
              )}
              <StatusBadge status={v.status} />
            </div>
            <p className="flex justify-between gap-3 text-muted">
              <span>
                {items} {items === 1 ? "item" : "items"}
              </span>
              <span className="text-heading tabular-nums">{money(v.total, order.totals.currency)}</span>
            </p>
            {v.tracking && (
              <p className="text-muted wrap-anywhere">
                {carrierName[v.tracking.carrier]}{" "}
                <a href={v.tracking.url} target="_blank" rel="noreferrer" className={`tabular-nums ${textLink}`}>
                  {v.tracking.number}
                  <span className="sr-only">, opens in a new tab</span>
                </a>
                {v.tracking.status && ` · ${v.tracking.status}`}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

type CustomerFields = "customer_name" | "email" | "phone" | "shipping_address" | "shipping_method" | "delivery_area" | "billing_address" | "note" | "created_at";

/** Who ordered and where it goes, on a package's page and on the primary order's. */
export function CustomerCard({ order, children }: { order: Pick<AdminOrderDetail & Order, CustomerFields>; children?: React.ReactNode }) {
  const { shipping_address: ship, billing_address: bill } = order;
  return (
    <Card as="section" className="flex flex-col gap-1 wrap-anywhere">
      <h2 className="mb-1 text-h6">Customer</h2>
      <p className="text-heading">{order.customer_name}</p>
      {order.email && <p className="text-muted">{order.email}</p>}
      {order.phone && <p className="text-muted">{order.phone}</p>}
      {children}
      {ship && (
        <>
          <h3 className="mt-3 font-sans text-body-1 font-semibold">Shipping</h3>
          <p>
            {addressLines(ship).map((l) => (
              <span key={l} className="block">{l}</span>
            ))}
          </p>
          <p className="text-muted">By {shippingMethodLabel(order.shipping_method, order.delivery_area)}</p>
        </>
      )}
      {ship && bill && (
        <>
          <h3 className="mt-3 font-sans text-body-1 font-semibold">Billing</h3>
          {sameBilling(order.customer_name, ship, bill) ? (
            <p className="text-muted">Same as shipping</p>
          ) : (
            <p>
              {[bill.name, ...addressLines(bill)].map((l) => (
                <span key={l} className="block">{l}</span>
              ))}
            </p>
          )}
        </>
      )}
      {order.note && (
        <p className="mt-2 rounded-lg bg-surface-muted px-3 py-2">
          <span className="font-semibold text-heading">Note:</span> {order.note}
        </p>
      )}
      <p className="mt-2 text-muted">
        Placed {new Date(order.created_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
      </p>
    </Card>
  );
}
