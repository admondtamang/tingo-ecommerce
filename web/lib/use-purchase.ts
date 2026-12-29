"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useCart } from "@/components/cart-provider";
import { ApiRequestError, cartApi } from "./api";
import type { ProductDetail } from "./types";

/** Choosing a size and quantity and adding them to the cart. Every product page uses it; each theme draws its own. */
export function usePurchase(product: ProductDetail) {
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

  function choose(id: string) {
    setVariantId(id);
    setQty(1);
  }

  return { variant, choose, qty, setQty, add, soldOut, pending, error, otherCurrency, missingSize: touched && !variant };
}
