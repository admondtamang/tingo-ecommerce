"use client";

import Link from "next/link";
import { money } from "@/lib/format";
import type { ProductDetail } from "@/lib/types";
import { usePurchase } from "@/lib/use-purchase";
import { Button, ButtonLink } from "./ds/button";
import { Card } from "./ds/card";
import { ShoppingBag, Truck } from "./ds/icons";
import { InlineAlert } from "./ds/inline-alert";
import { QuantityStepper } from "./quantity-stepper";

export function ProductPurchase({ product }: { product: ProductDetail }) {
  const { variant, choose, qty, setQty, add, soldOut, pending, error, otherCurrency, missingSize } = usePurchase(product);

  return (
    <Card className="flex flex-col gap-5 font-sans text-body-1 text-body">
      <div className="flex flex-col gap-2">
        <h1 className="font-heading text-h3 text-heading">{product.title}</h1>
        <p>{product.description}</p>
        <p className="text-muted">
          Category: <span className="text-heading">{product.categories.map((c) => c.name).join(", ")}</span>
          <span className="mx-1.5">·</span>
          Sold by{" "}
          <Link href={`/vendors/${product.vendor.slug}`} className="rounded-xs text-link underline-offset-5 hover:underline focus-ring">
            {product.vendor.name}
          </Link>
        </p>
        <p className="font-heading text-h4 text-heading tabular-nums">
          {money(product.price, product.currency)}
          {product.compare_at_price && <s className="ml-2 text-h6 font-normal text-muted">{money(product.compare_at_price, product.currency)}</s>}
        </p>
      </div>

      <p className="font-semibold text-heading">
        Color: <span className="font-normal text-body">{product.color}</span>
      </p>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-semibold text-heading">Size</legend>
        <div className="grid grid-cols-4 gap-2">
          {product.variants.map((v) => (
            <Button
              variant="bare"
              key={v.id}
              aria-pressed={v.id === variant?.id}
              disabled={!v.in_stock}
              onClick={() => choose(v.id)}
              className={
                "h-10.5 cursor-pointer rounded-full border border-control font-semibold text-heading transition-colors duration-150 focus-ring not-data-disabled:hover:border-control-hover " +
                "aria-pressed:border-primary aria-pressed:bg-primary-subtle aria-pressed:text-primary-hover data-disabled:cursor-not-allowed data-disabled:bg-surface-disabled data-disabled:text-disabled data-disabled:line-through " +
                (v.size.length > 3 ? "col-span-2" : "")
              }
            >
              {v.size}
            </Button>
          ))}
        </div>
        {missingSize && <p className="text-error">Choose a size first.</p>}
        {variant && variant.stock <= 3 && (
          <p className="text-warning-strong">
            Only {variant.stock} left in {variant.size}.
          </p>
        )}
      </fieldset>

      {error && (
        <InlineAlert
          tone="error"
          live
          actions={
            otherCurrency && (
              <>
                <Button variant="secondary" size="sm" onClick={() => add(true)} disabled={!variant || pending}>
                  Start a new cart
                </Button>
                <ButtonLink href="/cart" variant="secondary" size="sm">
                  Go to cart
                </ButtonLink>
              </>
            )
          }
        >
          {error}
        </InlineAlert>
      )}

      <div className="flex items-center gap-3">
        <QuantityStepper value={qty} max={variant?.stock ?? 1} onChange={setQty} disabled={!variant || pending} />
        <Button size="lg" icon={ShoppingBag} className="flex-1" onClick={() => add()} pending={pending} disabled={soldOut}>
          {soldOut ? "Sold out" : "Add to cart"}
        </Button>
      </div>

      <div className="flex items-center gap-3 rounded-lg bg-surface-muted px-4 py-3">
        <Truck className="size-5 shrink-0 text-primary-hover" aria-hidden="true" />
        <p className="text-muted">Cash on delivery. Any delivery fee is shown at checkout.</p>
      </div>
    </Card>
  );
}
