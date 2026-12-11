"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import type { Category, ProductSummary } from "@/lib/types";
import { isRemote, money } from "@/lib/format";
import { cls } from "./ui";

/** Home grid with client-side category filter (catalog is small). */
export function Storefront({ products, categories }: { products: ProductSummary[]; categories: Category[] }) {
  const [active, setActive] = useState<string>("all");
  const visible = active === "all" ? products : products.filter((p) => p.category_slugs.includes(active));
  const filters = [{ slug: "all", name: "All" }, ...categories.filter((c) => !c.parent_slug)];

  return (
    <div className="flex flex-col gap-5 md:gap-6">
      <nav aria-label="Product categories" className="-mx-4 px-4 md:mx-0 md:px-0 flex gap-2 overflow-x-auto no-scrollbar">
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

      <ul className="grid grid-cols-2 lg:grid-cols-3 gap-3 md:gap-6">
        {visible.map((p, i) => (
          <li key={p.id}>
            <ProductCard product={p} priority={i < 3} />
          </li>
        ))}
      </ul>
      {visible.length === 0 && <p className="font-body text-body-md text-on-surface-variant">No products in this category yet.</p>}
    </div>
  );
}

function ProductCard({ product: p, priority }: { product: ProductSummary; priority: boolean }) {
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
            {money(p.price)}
            {p.compare_at_price && (
              <s className="ml-1.5 text-on-surface-variant font-normal">{money(p.compare_at_price)}</s>
            )}
          </span>
        </div>
        <p className="hidden md:block font-body text-body-sm text-on-surface-variant">{p.summary}</p>
      </div>
    </Link>
  );
}
