"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import type { Category, ProductSummary } from "@/lib/types";
import { isRemote, money } from "@/lib/format";
import { cls } from "./ui";

export type Sort = "new" | "price-asc" | "price-desc";

// Amounts in different currencies do not compare: dollars first, then by amount.
const dollarsFirst = (a: ProductSummary, b: ProductSummary) => Number(a.currency !== "USD") - Number(b.currency !== "USD");

const sorters: Record<Sort, ((a: ProductSummary, b: ProductSummary) => number) | null> = {
  new: null, // the API's order: newest first
  "price-asc": (a, b) => dollarsFirst(a, b) || a.price - b.price,
  "price-desc": (a, b) => dollarsFirst(a, b) || b.price - a.price,
};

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

/**
 * Product grid with category filter and sort. On a vendor page (vendorPage)
 * cards leave out the vendor name and only categories that vendor sells are offered.
 */
export function Storefront({ products, categories, vendorPage = false }: { products: ProductSummary[]; categories: Category[]; vendorPage?: boolean }) {
  const { filters, active, setActive, sort, setSort, visible } = useProductFilter(products, categories, vendorPage);

  return (
    <div className="flex flex-col gap-5 md:gap-6">
      <div className="flex items-center gap-3">
      <nav aria-label="Product categories" className="-mx-4 px-4 md:mx-0 md:px-0 flex gap-2 overflow-x-auto no-scrollbar flex-1 min-w-0">
        {filters.map((c) => {
          const on = c.slug === active;
          return (
            <button
              key={c.slug}
              type="button"
              aria-pressed={on}
              onClick={() => setActive(c.slug)}
              className={
                "shrink-0 px-3.5 py-1.5 rounded-full border font-body text-label-md font-semibold transition-colors duration-[120ms] " +
                (on
                  ? "border-primary bg-surface-container-low text-primary"
                  : "border-outline-variant bg-surface-container-lowest text-on-surface-variant hover:text-on-surface hover:border-primary")
              }
            >
              {c.name}
            </button>
          );
        })}
      </nav>
        <label className="shrink-0 flex items-center gap-2 font-body text-label-md text-on-surface-variant">
          <span className="hidden sm:inline">Sort</span>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as Sort)}
            aria-label="Sort products"
            className="h-9 rounded-full border border-outline-variant bg-surface-container-lowest px-3 font-body text-label-md font-semibold text-on-surface"
          >
            <option value="new">Newest</option>
            <option value="price-asc">Price: low to high</option>
            <option value="price-desc">Price: high to low</option>
          </select>
        </label>
      </div>

      <ul className="grid grid-cols-2 lg:grid-cols-3 gap-3 md:gap-6">
        {visible.map((p, i) => (
          <li key={p.id}>
            <ProductCard product={p} priority={i < 3} showVendor={!vendorPage} />
          </li>
        ))}
      </ul>
      {visible.length === 0 && (
        <p className="font-body text-body-md text-on-surface-variant">
          {products.length === 0 ? "No products here yet." : "No products in this category yet."}
        </p>
      )}
    </div>
  );
}

function ProductCard({ product: p, priority, showVendor }: { product: ProductSummary; priority: boolean; showVendor: boolean }) {
  return (
    <Link
      href={`/products/${p.slug}`}
      className={`${cls.card} group h-full overflow-hidden flex flex-col hover:border-primary transition-colors duration-[120ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}
    >
      <div className="relative aspect-[4/5] bg-surface-container-low overflow-hidden">
        <Image
          src={p.image_url}
          unoptimized={isRemote(p.image_url)}
          alt={`${p.title} in ${p.color}`}
          fill
          priority={priority}
          sizes="(min-width: 1024px) 380px, 50vw"
          className="object-cover group-hover:scale-[1.02] transition-transform duration-200 ease-[var(--ease-standard)]"
        />
      </div>
      <div className="p-3 md:p-4 flex flex-col gap-1 flex-1">
        <div className="flex flex-col md:flex-row md:items-baseline md:justify-between gap-1 md:gap-2">
          <h2 className="font-headline text-title-md font-semibold text-on-surface line-clamp-1">{p.title}</h2>
          <span className={`${cls.price} text-on-surface shrink-0`}>
            {money(p.price, p.currency)}
            {p.compare_at_price && (
              <s className="ml-1.5 text-on-surface-variant font-normal">{money(p.compare_at_price, p.currency)}</s>
            )}
          </span>
        </div>
        {showVendor && <p className="font-body text-label-sm text-on-surface-variant line-clamp-1">{p.vendor.name}</p>}
        <p className="hidden md:block font-body text-body-sm text-on-surface-variant">{p.summary}</p>
      </div>
    </Link>
  );
}
