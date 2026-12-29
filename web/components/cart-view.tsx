"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { cartApi } from "@/lib/api";
import { isRemote, money, needsDeliveryArea } from "@/lib/format";
import { useCart } from "./cart-provider";
import { Button, ButtonLink } from "./ds/button";
import { Card } from "./ds/card";
import { CloseButton } from "./ds/close-button";
import { EmptyState } from "./ds/empty-state";
import { TextArea, TextField } from "./ds/field";
import { ArrowRight, ShoppingBag, Trash } from "./ds/icons";
import { InlineAlert } from "./ds/inline-alert";
import { Skeleton } from "./ds/spinner";
import { TotalsList } from "./order-summary";
import { QuantityStepper } from "./quantity-stepper";

export function CartView() {
  const { cart, run: runOp, pending } = useCart();
  const [error, setError] = useState<string | null>(null);
  const run = async (op: Parameters<typeof runOp>[0]) => {
    const err = await runOp(op);
    setError(err);
    return err;
  };
  const [code, setCode] = useState("");
  const [note, setNote] = useState<string | null>(null);

  if (!cart) return <CartSkeleton />;

  if (cart.items.length === 0) {
    return (
      <Card>
        <EmptyState as="h1" icon={ShoppingBag} title="Your cart is empty" actions={<ButtonLink href="/">Continue shopping</ButtonLink>}>
          Browse the store and add something you like.
        </EmptyState>
      </Card>
    );
  }

  const itemErrors = new Map(cart.errors.filter((e) => e.item_id).map((e) => [e.item_id!, e.message]));
  const cartErrors = cart.errors.filter((e) => !e.item_id);
  const blocking = cart.errors.some((e) => !e.code.startsWith("coupon"));
  const multiVendor = cart.vendors.length > 1;

  return (
    <div className="flex flex-col gap-6 font-sans text-body-1 text-body">
      <div className="flex items-baseline justify-between gap-4">
        <h1 className="font-heading text-h4 text-heading">Your cart</h1>
        <span className="text-muted">
          {cart.item_count} {cart.item_count === 1 ? "item" : "items"}
        </span>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_356px]">
        <div className="flex min-w-0 flex-col gap-4">
          {error && <InlineAlert tone="error" live>{error}</InlineAlert>}
          <ul className="flex flex-col gap-4">
            {cart.items.map((item) => (
              <Card as="li" compact key={item.id} className="flex gap-4">
                <Link href={`/products/${item.slug}`} className="relative size-20 shrink-0 overflow-hidden rounded-lg bg-surface-muted focus-ring md:size-24">
                  <Image src={item.image_url} unoptimized={isRemote(item.image_url)} alt={item.title} fill sizes="96px" className="object-cover" />
                </Link>
                <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="truncate font-sans text-body-1 font-semibold text-heading">{item.title}</h2>
                      <p className="text-muted">
                        {item.color} · Size {item.size}
                        {multiVendor && <> · {item.vendor.name}</>}
                      </p>
                    </div>
                    <span className="shrink-0 font-semibold text-heading tabular-nums">{money(item.line_total, item.currency)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <QuantityStepper
                      value={item.quantity}
                      max={Math.max(item.max_quantity, item.quantity)}
                      disabled={pending}
                      onChange={(q) => run(() => cartApi.updateItem(item.id, q))}
                    />
                    <Button variant="tertiary" size="sm" icon={Trash} aria-label={`Remove ${item.title}`} disabled={pending} onClick={() => run(() => cartApi.removeItem(item.id))}>
                      Remove
                    </Button>
                  </div>
                  {itemErrors.has(item.id) && <p className="text-error">{itemErrors.get(item.id)}</p>}
                </div>
              </Card>
            ))}
          </ul>

          <Card compact>
            <TextArea
              id="note"
              label="Order note"
              optional
              rows={2}
              value={note ?? cart.customer.note ?? ""}
              onChange={setNote}
              onBlur={() => note !== null && run(() => cartApi.updateCustomer({ note }))}
              placeholder="Add delivery instructions, gate code, or a gift message…"
            />
          </Card>
        </div>

        <Card as="aside" className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-24">
          <h2 className="font-heading text-h6 text-heading">Order summary</h2>

          {cart.coupon ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-success/60 bg-success-subtle py-2 pr-2 pl-3">
              <p>
                <span className="font-semibold text-heading">{cart.coupon.code}</span> · {cart.coupon.description}
              </p>
              <CloseButton small label={`Remove coupon ${cart.coupon.code}`} onClick={() => run(() => cartApi.removeCoupon())} />
            </div>
          ) : (
            <form
              className="flex items-end gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (code.trim() && (await run(() => cartApi.applyCoupon(code))) === null) setCode("");
              }}
            >
              <TextField id="promo" label="Promo code" value={code} onChange={(v) => setCode(v.toUpperCase())} placeholder="WELCOME10" className="flex-1" />
              <Button type="submit" variant="secondary" disabled={pending || !code.trim()}>
                Apply
              </Button>
            </form>
          )}
          {cartErrors.map((e) => (
            <p key={e.code} className="-mt-3 text-error">
              {e.message}
            </p>
          ))}

          <TotalsList totals={cart.totals} couponCode={cart.coupon?.code} areaMissing={needsDeliveryArea(cart)} />

          {multiVendor && (
            <p className="text-muted">
              Ships from {cart.vendors.length} sellers: {cart.vendors.map((v) => v.vendor.name).join(", ").replace(/\.?$/, ".")}
            </p>
          )}

          {blocking ? (
            <Button size="lg" disabled iconEnd={ArrowRight}>
              Proceed to checkout
            </Button>
          ) : (
            <ButtonLink href="/checkout" size="lg" iconEnd={ArrowRight}>
              Proceed to checkout
            </ButtonLink>
          )}
          <p className="-mt-2 text-center text-muted">Cash on Delivery available at next step</p>
        </Card>
      </div>
    </div>
  );
}

function CartSkeleton() {
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_356px]" aria-busy="true">
      <div className="flex flex-col gap-4">
        <Skeleton className="h-32" />
        <Skeleton className="h-32" />
      </div>
      <Skeleton className="h-80" />
    </div>
  );
}
