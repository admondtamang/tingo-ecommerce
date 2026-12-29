"use client";

import { useState } from "react";
import type { Category, ProductSummary } from "./types";

export type Sort = "new" | "price-asc" | "price-desc";

// Amounts in different currencies do not compare: dollars first, then by amount.
const dollarsFirst = (a: ProductSummary, b: ProductSummary) => Number(a.currency !== "USD") - Number(b.currency !== "USD");

const sorters: Record<Sort, ((a: ProductSummary, b: ProductSummary) => number) | null> = {
  new: null, // the API's order: newest first
  "price-asc": (a, b) => dollarsFirst(a, b) || a.price - b.price,
  "price-desc": (a, b) => dollarsFirst(a, b) || b.price - a.price,
};

/** What a sort menu offers. */
export const sorts: { value: Sort; label: string }[] = [
  { value: "new", label: "Newest" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
];

/** Client-side category filter and sort (catalogs are small). soldOnly offers only categories these products are in. */
export function useProductFilter(products: ProductSummary[], categories: Category[], soldOnly: boolean) {
  const [active, setActive] = useState<string>("all");
  const [sort, setSort] = useState<Sort>("new");
  const filtered = active === "all" ? products : products.filter((p) => p.category_slugs.includes(active));
  const sorter = sorters[sort];
  const visible = sorter ? [...filtered].sort(sorter) : filtered;
  const sold = new Set(products.flatMap((p) => p.category_slugs));
  const tops = categories.filter((c) => !c.parent_slug && (!soldOnly || sold.has(c.slug)));
  const filters = [{ slug: "all", name: "All" }, ...tops];
  return { filters, active, setActive, sort, setSort, visible };
}
