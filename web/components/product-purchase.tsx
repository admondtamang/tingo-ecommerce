"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ShoppingBag, Truck } from "lucide-react";
import type { ProductDetail } from "@/lib/types";
import { ApiRequestError, cartApi } from "@/lib/api";
import { money } from "@/lib/format";
import { useCart } from "./cart-provider";
import { QuantityStepper } from "./quantity-stepper";
import { Notice, cls } from "./ui";

/** On the vendor's own site (vendorSite) "Sold by" is left out: /vendors does not exist there. */
export function ProductPurchase({
  product,
  vendorSite = false,
  className = `${cls.card} p-5 md:p-8`,
}: {
  product: ProductDetail;
  vendorSite?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const { run, pending } = useCart();
  const [error, setError] = useState<string | null>(null);
  const [otherCurrency, setOtherCurrency] = useState(false);
  const firstAvailable = product.variants.find((v) => v.in_stock);
  const [variantId, setVariantId] = useState(product.variants.length === 1 ? firstAvailable?.id : undefined);
  const [qty, setQty] = useState(1);
  const [touched, setTouched] = useState(false);

  const variant = product.variants.find((v) => v.id === variantId);
  const soldOut = !firstAvailable;

  async function add(replaceCart?: boolean) {
    setTouched(true);
    if (!variant) return;
    const err = await run(async () => {
      try {
        return await cartApi.addItem(variant.id, qty, replaceCart);
      } catch (err) {
        setOtherCurrency(err instanceof ApiRequestError && err.code === "currency_mismatch");
        throw err;
      }
    });
    setError(err);
    if (!err) router.push("/cart");
  }

  return (
    <div className={`${className} flex flex-col gap-5`}>
      <div className="flex flex-col gap-2">
        <h1 className="text-headline-lg md:text-display-md/[42px] font-bold">{product.title}</h1>
        <p className="font-body text-body-lg text-on-surface-variant">{product.description}</p>
        <p className="font-body text-body-sm text-on-surface-variant">
          Category: <span className="text-on-surface">{product.categories.map((c) => c.name).join(", ")}</span>
          {!vendorSite && (
            <>
              <span className="mx-1.5">·</span>
              Sold by{" "}
              <Link href={`/vendors/${product.vendor.slug}`} className="text-on-surface font-semibold underline underline-offset-2 hover:text-primary">
                {product.vendor.name}
              </Link>
            </>
          )}
        </p>
        <p className="font-mono text-headline-md font-medium tabular-nums">
          {money(product.price, product.currency)}
          {product.compare_at_price && (
            <s className="ml-2 text-title-md text-on-surface-variant font-normal">{money(product.compare_at_price, product.currency)}</s>
          )}
        </p>
      </div>

      <p className="font-body text-label-md font-semibold">
        Color: <span className="font-normal text-on-surface-variant">{product.color}</span>
      </p>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-body text-label-md font-semibold">Size</legend>
        <div className="grid grid-cols-4 gap-2">
          {product.variants.map((v) => {
            const on = v.id === variantId;
            return (
              <button
                key={v.id}
                type="button"
                aria-pressed={on}
                disabled={!v.in_stock}
                onClick={() => {
                  setVariantId(v.id);
                  setQty(1);
                }}
                className={
                  "h-11 rounded-button border font-body text-label-lg font-semibold transition-colors duration-[120ms] " +
                  (v.size.length > 3 ? "col-span-2 " : "") +
                  (on
                    ? "border-primary bg-surface-container-low text-primary"
                    : "border-outline-variant bg-surface-container-lowest hover:border-primary") +
                  " disabled:line-through disabled:text-on-surface-variant/50 disabled:hover:border-outline-variant disabled:cursor-not-allowed"
                }
              >
                {v.size}
              </button>
            );
          })}
        </div>
        {touched && !variant && <p className="font-body text-body-sm text-error">Choose a size first.</p>}
        {variant && variant.stock <= 3 && (
          <p className="font-body text-body-sm text-accent">Only {variant.stock} left in {variant.size}.</p>
        )}
      </fieldset>

      {error && (
        <Notice>
          {error}
          {otherCurrency && (
            <span className="mt-3 flex flex-wrap gap-2">
              <button type="button" className={cls.btnSecondary} onClick={() => add(true)} disabled={!variant || pending}>
                Start a new cart
              </button>
              <Link href="/cart" className={cls.btnSecondary}>
                Go to cart
              </Link>
            </span>
          )}
        </Notice>
      )}

      <div className="flex gap-3">
        <QuantityStepper value={qty} max={variant?.stock ?? 1} onChange={setQty} disabled={!variant || pending} />
        <button type="button" className={`${cls.btnPrimary} flex-1`} onClick={() => add()} disabled={pending || soldOut}>
          <ShoppingBag className="size-[18px]" aria-hidden="true" />
          {soldOut ? "Sold out" : pending ? "Adding…" : "Add to cart"}
        </button>
      </div>

      <div className="flex items-center gap-3 rounded-lg border border-outline-variant bg-surface-container-low px-4 py-3">
        <Truck className="size-5 text-primary shrink-0" aria-hidden="true" />
        <p className="font-body text-body-sm text-on-surface-variant">Cash on delivery. Any delivery fee is shown at checkout.</p>
      </div>
    </div>
  );
}
