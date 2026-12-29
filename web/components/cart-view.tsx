"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, ShoppingBag, Trash2, X } from "lucide-react";
import { cartApi } from "@/lib/api";
import { isRemote, money, needsDeliveryArea } from "@/lib/format";
import { useCart } from "./cart-provider";
import { QuantityStepper } from "./quantity-stepper";
import { TotalsList } from "./order-summary";
import { Notice, cls } from "./ui";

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
      <div className={`${cls.card} p-10 flex flex-col items-center text-center gap-4`}>
        <ShoppingBag className="size-10 text-on-surface-variant" aria-hidden="true" />
        <h1 className="text-headline-md font-semibold">Your cart is empty</h1>
        <p className="font-body text-body-md text-on-surface-variant">Browse the store and add something you like.</p>
        <Link href="/" className={cls.btnPrimary}>
          Continue shopping
        </Link>
      </div>
    );
  }

  const itemErrors = new Map(cart.errors.filter((e) => e.item_id).map((e) => [e.item_id!, e.message]));
  const cartErrors = cart.errors.filter((e) => !e.item_id);
  const blocking = cart.errors.some((e) => !e.code.startsWith("coupon"));
  const multiVendor = cart.vendors.length > 1;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-baseline justify-between">
        <h1 className="text-headline-lg font-bold">Your cart</h1>
        <span className="font-body text-body-md text-on-surface-variant">
          {cart.item_count} {cart.item_count === 1 ? "item" : "items"}
        </span>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_356px] items-start">
        <div className="min-w-0 flex flex-col gap-4">
          {error && <Notice>{error}</Notice>}
          <ul className="flex flex-col gap-4">
            {cart.items.map((item) => (
              <li key={item.id} className={`${cls.card} p-4 flex gap-4`}>
                <Link href={`/products/${item.slug}`} className="relative shrink-0 size-20 md:size-24 rounded-lg overflow-hidden bg-surface-container-low">
                  <Image src={item.image_url} unoptimized={isRemote(item.image_url)} alt="" fill sizes="96px" className="object-cover" />
                </Link>
                <div className="flex-1 min-w-0 flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-headline text-title-md font-semibold truncate">{item.title}</h2>
                      <p className="font-body text-body-sm text-on-surface-variant">
                        {item.color} · Size {item.size}
                        {multiVendor && <> · {item.vendor.name}</>}
                      </p>
                    </div>
                    <span className={`${cls.price} shrink-0`}>{money(item.line_total, item.currency)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <QuantityStepper
                      size="sm"
                      value={item.quantity}
                      max={Math.max(item.max_quantity, item.quantity)}
                      disabled={pending}
                      onChange={(q) => run(() => cartApi.updateItem(item.id, q))}
                    />
                    <button
                      type="button"
                      onClick={() => run(() => cartApi.removeItem(item.id))}
                      disabled={pending}
                      className="inline-flex items-center gap-1.5 font-body text-label-md font-semibold text-on-surface-variant hover:text-error"
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                      Remove
                    </button>
                  </div>
                  {itemErrors.has(item.id) && <p className="font-body text-body-sm text-error">{itemErrors.get(item.id)}</p>}
                </div>
              </li>
            ))}
          </ul>

          <div className={`${cls.card} p-4`}>
            <label htmlFor="note" className={cls.label}>
              Order note (optional)
            </label>
            <textarea
              id="note"
              rows={2}
              value={note ?? cart.customer.note ?? ""}
              onChange={(e) => setNote(e.target.value)}
              onBlur={() => note !== null && run(() => cartApi.updateCustomer({ note }))}
              placeholder="Add delivery instructions, gate code, or a gift message…"
              className={`${cls.input} h-auto py-3 resize-y`}
            />
          </div>
        </div>

        <aside className={`${cls.card} min-w-0 p-6 flex flex-col gap-5 lg:sticky lg:top-24`}>
          <h2 className="text-title-lg font-semibold">Order summary</h2>

          {cart.coupon ? (
            <div className="flex items-center justify-between rounded-lg border border-success/30 bg-success-container px-3 py-2">
              <div className="font-body text-body-sm text-on-success-container">
                <span className="font-mono font-medium">{cart.coupon.code}</span> · {cart.coupon.description}
              </div>
              <button
                type="button"
                aria-label={`Remove coupon ${cart.coupon.code}`}
                onClick={() => run(() => cartApi.removeCoupon())}
                className="text-on-success-container hover:opacity-70"
              >
                <X className="size-4" />
              </button>
            </div>
          ) : (
            <form
              className="flex flex-col"
              onSubmit={async (e) => {
                e.preventDefault();
                if (code.trim() && (await run(() => cartApi.applyCoupon(code))) === null) setCode("");
              }}
            >
              <label htmlFor="promo" className={cls.label}>
                Promo code
              </label>
              <div className="flex gap-2">
                <input
                  id="promo"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="WELCOME10"
                  className={`${cls.input} h-10 font-mono text-mono-md`}
                />
                <button type="submit" className={cls.btnSecondary} disabled={pending || !code.trim()}>
                  Apply
                </button>
              </div>
            </form>
          )}
          {cartErrors.map((e) => (
            <p key={e.code} className="-mt-3 font-body text-body-sm text-error">
              {e.message}
            </p>
          ))}

          <TotalsList totals={cart.totals} couponCode={cart.coupon?.code} areaMissing={needsDeliveryArea(cart)} />

          {multiVendor && (
            <p className="font-body text-body-sm text-on-surface-variant">
              Ships from {cart.vendors.length} sellers: {cart.vendors.map((v) => v.vendor.name).join(", ").replace(/\.?$/, ".")}
            </p>
          )}

          <Link
            href="/checkout"
            aria-disabled={blocking}
            className={`${cls.btnPrimary} ${blocking ? "pointer-events-none opacity-50" : ""}`}
          >
            Proceed to checkout
            <ArrowRight className="size-[18px]" aria-hidden="true" />
          </Link>
          <p className="-mt-2 text-center font-body text-body-sm text-on-surface-variant">Cash on Delivery available at next step</p>
        </aside>
      </div>
    </div>
  );
}

function CartSkeleton() {
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_356px] animate-pulse" aria-busy="true">
      <div className="flex flex-col gap-4">
        <div className="h-32 rounded-xl bg-surface-container" />
        <div className="h-32 rounded-xl bg-surface-container" />
      </div>
      <div className="h-80 rounded-xl bg-surface-container" />
    </div>
  );
}
