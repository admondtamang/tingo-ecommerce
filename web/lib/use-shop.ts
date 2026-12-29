"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { moreProducts } from "./api";
import { shopHref, shopParams, type Shop } from "./shop";
import type { Category, ListResponse, ProductSummary } from "./types";
import { useLoadMore } from "./use-load-more";

export type ShopProps = {
  /** The page of products that `shop` asks for. */
  products: ListResponse<ProductSummary>;
  /** The categories to offer. */
  categories: Category[];
  shop: Shop;
  /** The address of this page, without a category or order. */
  path: string;
  /** Slug, when these are one vendor's products. */
  vendor?: string;
};

/** A product grid: its category and order live in the address, and more products load while scrolling. */
export function useShop({ products, categories, shop, path, vendor }: ShopProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [picked, pick] = useOptimistic(shop); // a press shows at once, the products follow
  const { rows, rowsRef, more } = useLoadMore({
    id: shopHref(path, shop),
    first: products,
    load: (page) => moreProducts(shopParams({ ...shop, page }, vendor)),
    rowKey: (p) => p.id,
  });

  const go = (to: Shop) =>
    startTransition(() => {
      pick(to);
      router.push(shopHref(path, to), { scroll: false });
    });
  const tops = categories.filter((c) => !c.parent_slug);

  return {
    /** Props of a Link per category; "All" comes first. */
    filters: [{ slug: undefined, name: "All" }, ...tops].map((c) => {
      const to: Shop = { category: c.slug, sort: picked.sort, page: 1 };
      return {
        name: c.name,
        link: {
          href: shopHref(path, to),
          scroll: false,
          prefetch: false,
          "aria-current": picked.category === c.slug ? ("true" as const) : undefined,
          onNavigate: (e: { preventDefault: () => void }) => {
            e.preventDefault();
            go(to);
          },
        },
      };
    }),
    sort: picked.sort,
    setSort: (sort: Shop["sort"]) => go({ ...picked, sort, page: 1 }),
    /** The products of the last press are on their way. */
    pending,
    rows,
    rowsRef,
    more,
    href: (page: number) => shopHref(path, { ...shop, page }),
  };
}
