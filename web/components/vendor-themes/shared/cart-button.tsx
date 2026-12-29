"use client";

import Link from "next/link";
import { useCart } from "@/components/cart-provider";
import { ShoppingBag } from "@/components/ds/icons";
import { cls } from "./styles";

export function CartButton() {
  const { cart } = useCart();
  const count = cart?.item_count ?? 0;
  return (
    <Link href="/cart" className={cls.btnSecondary} aria-label={`Cart, ${count} items`}>
      <ShoppingBag className="size-[18px]" aria-hidden="true" />
      <span>Cart</span>
      <span className="inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full bg-primary text-on-primary font-mono text-label-md tabular-nums">
        {count}
      </span>
    </Link>
  );
}
