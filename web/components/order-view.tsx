"use client";

import Image from "next/image";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import { Banknote, Check, X } from "lucide-react";
import { checkoutApi, errorMessage } from "@/lib/api";
import { addressLines, isRemote, money, sameBilling, shippingMethodLabel, statusText } from "@/lib/format";
import type { Order } from "@/lib/types";
import { TotalsList } from "./order-summary";
import { TrackingInfo } from "./tracking-info";
import { Notice, cls } from "./ui";

export function OrderView({ params }: { params: Promise<{ number: string }> }) {
  const { number } = use(params);
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    checkoutApi.getOrder(number).then(setOrder, (e) => setError(errorMessage(e)));
  }, [number]);

  if (error) return <Notice>{error}</Notice>;
  if (!order) return <div className="h-96 rounded-xl bg-surface-container animate-pulse" />;

  const addr = order.shipping_address;
  const bill = order.billing_address;
  const billingSame = sameBilling(order.customer_name, addr, bill);
  const packages = order.vendor_orders;
  const cancelled = packages.every((v) => v.status === "cancelled");
  const open = packages.filter((v) => v.status === "pending" || v.status === "out_for_delivery");
  /** Still to be paid at the door. */
  const due = open.reduce((sum, v) => sum + v.total, 0);
  /** null while nothing has been sent: the confirmation still stands. */
  const progress = cancelled
    ? { heading: "Your order was cancelled", text: "Nothing will be delivered and there is nothing to pay." }
    : open.length === 0
      ? { heading: "Your order was delivered", text: "Thank you for shopping with us." }
      : open.some((v) => v.status === "out_for_delivery")
        ? { heading: "Your order is on its way", text: "See the latest status below." }
        : packages.some((v) => v.status === "collected")
          ? { heading: "Part of your order was delivered", text: "We are still preparing the rest." }
          : null;
  const StateIcon = cancelled ? X : Check;
  return (
    <div className="mx-auto max-w-[656px] flex flex-col gap-6 wrap-anywhere">
      <section className={`${cls.card} p-6 md:p-8 flex flex-col gap-4`}>
        <span className={`grid place-items-center size-12 rounded-full ${cancelled ? "bg-error-container" : "bg-success-container"}`}>
          <span className={`grid place-items-center size-6 rounded-full ${cancelled ? "bg-on-error-container" : "bg-on-success-container"}`}>
            <StateIcon className="size-4 text-white" strokeWidth={3} aria-hidden="true" />
          </span>
        </span>
        <div>
          <p className="font-mono text-mono-md text-on-surface-variant">Order #{order.number}</p>
          <h1 className="text-headline-lg font-bold mt-1">{progress?.heading ?? "Your order is confirmed"}</h1>
          <p className="mt-1 font-body text-body-md text-on-surface-variant">
            {progress ? (
              progress.text
            ) : (
              <>
                {order.email ? (
                  <>
                    We sent a confirmation to <strong className="text-on-surface">{order.email}</strong>.{" "}
                  </>
                ) : (
                  <>
                    The courier will contact you at <strong className="text-on-surface">{order.phone}</strong>.{" "}
                  </>
                )}
                Your package will arrive in 2–4 business days.
              </>
            )}
          </p>
        </div>
        {due > 0 && (
          <div className="flex items-center gap-3 rounded-lg border border-outline-variant bg-surface-container-low p-4">
            <Banknote className="size-6 text-primary shrink-0" aria-hidden="true" />
            <div className="flex-1">
              <p className="font-headline text-title-md font-semibold">Cash on Delivery</p>
              <p className="font-body text-body-sm text-on-surface-variant">Pay in cash when your order arrives</p>
            </div>
            <span className="font-mono text-title-lg font-medium tabular-nums">{money(due, order.totals.currency)}</span>
          </div>
        )}
      </section>

      <section className={`${cls.card} p-6 md:p-8 flex flex-col gap-6`}>
        <div className="grid sm:grid-cols-3 gap-4 font-body text-body-md">
          <div>
            <h2 className={cls.label}>Shipping to</h2>
            <p>{order.customer_name}</p>
            {addressLines(addr).map((l) => (
              <p key={l}>{l}</p>
            ))}
            <p className="mt-2 text-body-sm text-on-surface-variant">By {shippingMethodLabel(order.shipping_method, order.delivery_area)}</p>
          </div>
          <div>
            <h2 className={cls.label}>Billing</h2>
            {billingSame ? (
              <p className="text-on-surface-variant">Same as shipping</p>
            ) : (
              <>
                <p>{bill.name}</p>
                {addressLines(bill).map((l) => (
                  <p key={l}>{l}</p>
                ))}
              </>
            )}
          </div>
          <div>
            <h2 className={cls.label}>Payment status</h2>
            <p>{cancelled ? "Nothing to pay" : order.payment_status === "collected" ? "Paid in cash" : "Pending collection on delivery"}</p>
          </div>
        </div>

        <div className="border-t border-outline-variant pt-5">
          <h2 className={`${cls.label} mb-3`}>{packages.length === 1 ? "Package" : "Packages"}</h2>
          <ul className="flex flex-col gap-4">
            {packages.map((v) => (
              <li key={v.vendor.id} className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-4">
                  <p className="font-headline text-title-md font-semibold">{v.vendor.name}</p>
                  <p className="shrink-0 font-body text-body-md font-semibold">{statusText[v.status]}</p>
                </div>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Shipping {v.shipping === 0 ? "free" : money(v.shipping, order.totals.currency)}
                </p>
                {v.tracking && v.status !== "cancelled" && <TrackingInfo tracking={v.tracking} />}
              </li>
            ))}
          </ul>
        </div>

        <div className="border-t border-outline-variant pt-5">
          <h2 className={`${cls.label} mb-3`}>Items ordered</h2>
          <ul className="flex flex-col gap-4">
            {order.items.map((i) => (
              <li key={i.sku} className="flex items-center gap-4">
                <div className="relative size-16 shrink-0 rounded-lg overflow-hidden bg-surface-container-low">
                  <Image src={i.image_url} unoptimized={isRemote(i.image_url)} alt="" fill sizes="64px" className="object-cover" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-headline text-title-md font-semibold truncate">{i.title}</p>
                  <p className="font-body text-body-sm text-on-surface-variant">
                    {i.color} · Size {i.size} · Qty {i.quantity}
                  </p>
                </div>
                <span className={cls.price}>{money(i.line_total, order.totals.currency)}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="border-t border-outline-variant pt-5">
          <TotalsList totals={order.totals} couponCode={order.coupon_code} totalLabel={open.length === packages.length ? "Due on delivery" : "Total"} />
        </div>
      </section>

      <Link href="/" className={`${cls.btnPrimary} self-start`}>
        Continue shopping
      </Link>
    </div>
  );
}
