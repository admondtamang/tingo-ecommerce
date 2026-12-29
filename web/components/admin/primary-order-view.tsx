"use client";

import Image from "next/image";
import Link from "next/link";
import { use } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { adminApi, errorMessage } from "@/lib/api";
import { addressLines, carrierName, isRemote, money, sameBilling, shippingMethodLabel } from "@/lib/format";
import type { AdminOrderDetail, Order } from "@/lib/types";
import { TotalsList } from "../order-summary";
import { Notice, cls } from "../ui";
import { AdminHeader, StatusBadge } from "./admin-shell";
import { adminKeys } from "./query-keys";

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
      <AdminHeader title={<span className="font-mono">#{number}</span>}>
        <Link href="/admin/platform/orders" className={cls.btnSecondary}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          All orders
        </Link>
      </AdminHeader>
      <div className="p-4 md:p-8 flex flex-col gap-5 max-w-[1100px]">
        {query.isError && <Notice>{errorMessage(query.error)}</Notice>}
        {query.isPending && <div className="h-80 rounded-xl bg-surface-container animate-pulse" />}
        {order && (
          <div className="grid gap-5 lg:grid-cols-[1fr_320px] items-start">
            <div className="min-w-0 flex flex-col gap-5">
              <section className={`${cls.card} p-6 flex flex-col gap-2`}>
                <h2 className="text-title-lg font-semibold">Packages</h2>
                <p className="font-body text-body-sm text-on-surface-variant">
                  One per vendor. Open a package to change its status or tracking; each vendor collects its own cash.
                </p>
                <PackageList order={order} />
              </section>
              <section className={`${cls.card} p-6 flex flex-col gap-4`}>
                <h2 className="text-title-lg font-semibold">Items</h2>
                <ul className="flex flex-col divide-y divide-outline-variant">
                  {order.items.map((it) => (
                    <li key={it.sku} className="flex items-center gap-4 py-3">
                      <Image src={it.image_url} unoptimized={isRemote(it.image_url)} alt="" width={56} height={56} className="size-14 rounded-lg object-cover bg-surface-container" />
                      <div className="min-w-0 flex-1">
                        <p className="font-body text-label-lg font-semibold truncate">{it.title}</p>
                        <p className="font-body text-body-sm text-on-surface-variant">
                          {it.color} · Size {it.size} · <span className="font-mono">{it.sku}</span>
                        </p>
                        <p className="font-body text-body-sm text-on-surface-variant">{it.vendor.name}</p>
                      </div>
                      <p className="text-right font-body text-body-sm text-on-surface-variant whitespace-nowrap">
                        {it.quantity} × {money(it.unit_price, order.totals.currency)}
                        <span className={`block text-on-surface ${cls.price}`}>{money(it.line_total, order.totals.currency)}</span>
                      </p>
                    </li>
                  ))}
                </ul>
                <div className="pt-3 border-t border-outline-variant">
                  <TotalsList totals={order.totals} couponCode={order.coupon_code} />
                </div>
              </section>
            </div>
            <aside className="min-w-0 flex flex-col gap-5">
              <section className={`${cls.card} p-6 font-body text-body-md`}>
                <h2 className={cls.label}>Payment</h2>
                <p>{paymentText(order)}</p>
              </section>
              <CustomerCard order={order} />
            </aside>
          </div>
        )}
      </div>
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
    <section className={`${cls.card} p-6 flex flex-col gap-2`}>
      <h2 className={cls.label}>Primary order</h2>
      <Link href={href} className="self-start font-mono text-mono-md text-primary hover:underline">
        #{number}
      </Link>
      {query.isError && <Notice>{errorMessage(query.error)}</Notice>}
      {query.data && <PackageList order={query.data} current={current} />}
    </section>
  );
}

function PackageList({ order, current }: { order: Order; current?: string }) {
  return (
    <ul className="flex flex-col divide-y divide-outline-variant font-body text-body-md">
      {order.vendor_orders.map((v) => {
        const items = order.items.reduce((n, i) => (i.vendor.id === v.vendor.id ? n + i.quantity : n), 0);
        return (
          <li key={v.id} className="py-3 flex flex-col gap-1">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              {v.id === current ? (
                <span className="font-semibold" aria-current="true">
                  {v.vendor.name} <span className="font-normal text-on-surface-variant">(this package)</span>
                </span>
              ) : (
                <Link href={`/admin/platform/v/${v.vendor.id}/orders/${v.id}`} className="font-semibold text-primary hover:underline">
                  {v.vendor.name}
                </Link>
              )}
              <StatusBadge status={v.status} />
            </div>
            <p className="flex justify-between gap-3 text-body-sm text-on-surface-variant">
              <span>
                {items} {items === 1 ? "item" : "items"}
              </span>
              <span className={`${cls.price} text-on-surface`}>{money(v.total, order.totals.currency)}</span>
            </p>
            {v.tracking && (
              <p className="text-body-sm text-on-surface-variant wrap-anywhere">
                {carrierName[v.tracking.carrier]}{" "}
                <a href={v.tracking.url} target="_blank" rel="noreferrer" className="font-mono underline">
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
    <section className={`${cls.card} p-6 flex flex-col gap-1 font-body text-body-md`}>
      <h2 className={`${cls.label} mb-1`}>Customer</h2>
      <p>{order.customer_name}</p>
      {order.email && <p className="text-on-surface-variant break-all">{order.email}</p>}
      {order.phone && <p className="text-on-surface-variant">{order.phone}</p>}
      {children}
      {ship && (
        <>
          <h3 className="mt-3 text-label-md font-semibold text-on-surface-variant">Shipping</h3>
          <p>
            {addressLines(ship).map((l) => (
              <span key={l} className="block">{l}</span>
            ))}
          </p>
          <p className="text-body-sm text-on-surface-variant">By {shippingMethodLabel(order.shipping_method, order.delivery_area)}</p>
        </>
      )}
      {ship && bill && (
        <>
          <h3 className="mt-3 text-label-md font-semibold text-on-surface-variant">Billing</h3>
          {sameBilling(order.customer_name, ship, bill) ? (
            <p className="text-on-surface-variant">Same as shipping</p>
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
        <p className="mt-2 rounded-lg bg-surface-container-low px-3 py-2 text-body-sm">
          <span className="font-semibold">Note:</span> {order.note}
        </p>
      )}
      <p className="mt-2 text-body-sm text-on-surface-variant">
        Placed {new Date(order.created_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
      </p>
    </section>
  );
}
