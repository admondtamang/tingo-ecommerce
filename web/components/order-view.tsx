"use client";

import { use, useEffect, useState, type ReactNode } from "react";
import { checkoutApi, errorMessage } from "@/lib/api";
import { addressLines, money, sameBilling, shippingMethodLabel } from "@/lib/format";
import type { Order } from "@/lib/types";
import { ButtonLink } from "./ds/button";
import { Card } from "./ds/card";
import { CloseCircle, Money, TickCircle } from "./ds/icons";
import { InlineAlert } from "./ds/inline-alert";
import { Skeleton } from "./ds/spinner";
import { ItemRow } from "./item-row";
import { TotalsList } from "./order-summary";
import { StatusBadge } from "./status-badge";
import { TrackingInfo } from "./tracking-info";

export function OrderView({ params }: { params: Promise<{ number: string }> }) {
  const { number } = use(params);
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    checkoutApi.getOrder(number).then(setOrder, (e) => setError(errorMessage(e)));
  }, [number]);

  if (error) return <InlineAlert tone="error" live>{error}</InlineAlert>;
  if (!order) return <Skeleton className="h-96" />;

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
  const StateIcon = cancelled ? CloseCircle : TickCircle;
  return (
    <div className="mx-auto flex max-w-[656px] flex-col gap-6 font-sans text-body-1 text-body wrap-anywhere">
      <Card as="section" className="flex flex-col gap-4">
        <span className={`grid size-12 place-items-center rounded-full ${cancelled ? "bg-error-subtle text-error-strong" : "bg-success-subtle text-success-strong"}`}>
          <StateIcon className="size-7" aria-hidden="true" />
        </span>
        <div>
          <p className="text-muted tabular-nums">Order #{order.number}</p>
          <h1 className="mt-1 font-heading text-h4 text-heading">{progress?.heading ?? "Your order is confirmed"}</h1>
          <p className="mt-1">
            {progress ? (
              progress.text
            ) : (
              <>
                {order.email ? (
                  <>
                    Your confirmation goes to <strong className="font-semibold text-heading">{order.email}</strong>.{" "}
                  </>
                ) : (
                  <>
                    The courier will contact you at <strong className="font-semibold text-heading">{order.phone}</strong>.{" "}
                  </>
                )}
                Your package will arrive in 2–4 business days.
              </>
            )}
          </p>
        </div>
        {due > 0 && (
          <div className="flex items-center gap-3 rounded-lg bg-surface-muted p-4">
            <Money className="size-6 shrink-0 text-primary-hover" aria-hidden="true" />
            <div className="flex-1">
              <p className="font-semibold text-heading">Cash on Delivery</p>
              <p className="text-muted">Pay in cash when your order arrives</p>
            </div>
            <span className="text-subtitle-3 font-semibold text-heading tabular-nums">{money(due, order.totals.currency)}</span>
          </div>
        )}
      </Card>

      <Card as="section" className="flex flex-col gap-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <Part title="Shipping to">
            <p>{order.customer_name}</p>
            {addressLines(addr).map((l) => (
              <p key={l}>{l}</p>
            ))}
            <p className="mt-2 text-muted">By {shippingMethodLabel(order.shipping_method, order.delivery_area)}</p>
          </Part>
          <Part title="Billing">
            {billingSame ? (
              <p>Same as shipping</p>
            ) : (
              <>
                <p>{bill.name}</p>
                {addressLines(bill).map((l) => (
                  <p key={l}>{l}</p>
                ))}
              </>
            )}
          </Part>
          <Part title="Payment status">
            <p>{cancelled ? "Nothing to pay" : order.payment_status === "collected" ? "Paid in cash" : "Pending collection on delivery"}</p>
          </Part>
        </div>

        <Part line title={packages.length === 1 ? "Package" : "Packages"}>
          <ul className="flex flex-col gap-4">
            {packages.map((v) => (
              <li key={v.vendor.id} className="flex flex-col gap-1">
                <div className="flex items-start justify-between gap-4">
                  <p className="font-semibold text-heading">{v.vendor.name}</p>
                  <StatusBadge status={v.status} />
                </div>
                <p className="text-muted">Shipping {v.shipping === 0 ? "free" : money(v.shipping, order.totals.currency)}</p>
                {v.tracking && v.status !== "cancelled" && <TrackingInfo tracking={v.tracking} />}
              </li>
            ))}
          </ul>
        </Part>

        <Part line title="Items ordered">
          <ul className="flex flex-col gap-4">
            {order.items.map((i) => (
              <ItemRow key={i.sku} image={i.image_url} title={i.title} note={`${i.color} · Size ${i.size} · Qty ${i.quantity}`} price={money(i.line_total, order.totals.currency)} />
            ))}
          </ul>
        </Part>

        <div className="border-t border-divider pt-5">
          <TotalsList totals={order.totals} couponCode={order.coupon_code} totalLabel={open.length === packages.length ? "Due on delivery" : "Total"} />
        </div>
      </Card>

      <ButtonLink href="/" className="self-start">
        Continue shopping
      </ButtonLink>
    </div>
  );
}

function Part({ title, line, children }: { title: string; line?: boolean; children: ReactNode }) {
  return (
    <div className={line ? "border-t border-divider pt-5" : undefined}>
      <h2 className={`font-sans text-body-1 font-semibold text-heading ${line ? "mb-3" : "mb-1"}`}>{title}</h2>
      {children}
    </div>
  );
}
