"use client";

import Link from "next/link";
import { Button } from "@/components/ds/button";
import { ShoppingBag, Truck } from "@/components/ds/icons";
import type { ProductDetail } from "@/lib/types";
import { money } from "@/lib/format";
import { usePurchase } from "@/lib/use-purchase";
import { QuantityStepper } from "./quantity-stepper";
import { cls, Notice } from "./styles";

/** Size, quantity and add to cart on a vendor's own site. */
export function Purchase({
  product,
  className = `${cls.card} p-5 md:p-8`,
}: {
  product: ProductDetail;
  className?: string;
}) {
  const { variant, choose, qty, setQty, add, soldOut, pending, error, otherCurrency, missingSize } = usePurchase(product);

  return (
    <div className={`${className} flex flex-col gap-5`}>
      <div className="flex flex-col gap-2">
        <h1 className="text-headline-lg md:text-display-md/[42px] font-bold">{product.title}</h1>
        <p className="font-sans text-body-lg text-muted">{product.description}</p>
        <p className="font-sans text-body-sm text-muted">
          Category: <span className="text-heading">{product.categories.map((c) => c.name).join(", ")}</span>
        </p>
        <p className="font-mono text-headline-md font-medium tabular-nums">
          {money(product.price, product.currency)}
          {product.compare_at_price && (
            <s className="ml-2 text-title-md text-muted font-normal">{money(product.compare_at_price, product.currency)}</s>
          )}
        </p>
      </div>

      <p className="font-sans text-label-md font-semibold">
        Color: <span className="font-normal text-muted">{product.color}</span>
      </p>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-sans text-label-md font-semibold">Size</legend>
        <div className="grid grid-cols-4 gap-2">
          {product.variants.map((v) => {
            const on = v.id === variant?.id;
            return (
              <Button
                variant="bare"
                key={v.id}
                aria-pressed={on}
                disabled={!v.in_stock}
                onClick={() => choose(v.id)}
                className={
                  "h-11 rounded-button border font-sans text-label-lg font-semibold transition-colors duration-[120ms] " +
                  (v.size.length > 3 ? "col-span-2 " : "") +
                  (on
                    ? "border-primary bg-surface-muted text-primary"
                    : "border-control bg-surface-raised hover:border-primary") +
                  " disabled:line-through disabled:text-muted/50 disabled:hover:border-control disabled:cursor-not-allowed"
                }
              >
                {v.size}
              </Button>
            );
          })}
        </div>
        {missingSize && <p className="font-sans text-body-sm text-error">Choose a size first.</p>}
        {variant && variant.stock <= 3 && (
          <p className="font-sans text-body-sm text-warning">Only {variant.stock} left in {variant.size}.</p>
        )}
      </fieldset>

      {error && (
        <Notice>
          {error}
          {otherCurrency && (
            <span className="mt-3 flex flex-wrap gap-2">
              <Button variant="bare" className={cls.btnSecondary} onClick={() => add(true)} disabled={!variant || pending}>
                Start a new cart
              </Button>
              <Link href="/cart" className={cls.btnSecondary}>
                Go to cart
              </Link>
            </span>
          )}
        </Notice>
      )}

      <div className="flex gap-3">
        <QuantityStepper value={qty} max={variant?.stock ?? 1} onChange={setQty} disabled={!variant || pending} />
        <Button variant="bare" className={`${cls.btnPrimary} flex-1`} onClick={() => add()} disabled={pending || soldOut}>
          <ShoppingBag className="size-[18px]" aria-hidden="true" />
          {soldOut ? "Sold out" : pending ? "Adding…" : "Add to cart"}
        </Button>
      </div>

      <div className="flex items-center gap-3 rounded-lg border border-control bg-surface-muted px-4 py-3">
        <Truck className="size-5 text-primary shrink-0" aria-hidden="true" />
        <p className="font-sans text-body-sm text-muted">Cash on delivery. Any delivery fee is shown at checkout.</p>
      </div>
    </div>
  );
}
