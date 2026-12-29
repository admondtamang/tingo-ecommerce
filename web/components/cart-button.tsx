"use client";

import { useCart } from "./cart-provider";
import { ButtonLink } from "./ds/button";
import { ShoppingBag } from "./ds/icons";

export function CartButton() {
  const { cart } = useCart();
  const count = cart?.item_count ?? 0;
  return (
    <ButtonLink href="/cart" variant="secondary" size="sm" icon={ShoppingBag} aria-label={`Cart, ${count} items`}>
      Cart
      <span className="ml-1 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-caption-1 text-on-primary tabular-nums">{count}</span>
    </ButtonLink>
  );
}
