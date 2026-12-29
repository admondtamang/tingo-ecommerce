"use client";

import Image from "next/image";
import Link from "next/link";
import { Select } from "@/components/ds/select";
import { FromStart, LoadMore } from "@/components/load-more";
import { isRemote, money } from "@/lib/format";
import { sorts } from "@/lib/shop";
import type { ProductSummary } from "@/lib/types";
import { useShop, type ShopProps } from "@/lib/use-shop";
import { cls } from "../shared/styles";

/** Product grid with category filter and sort; more products load while scrolling. */
export function ClassicShop(props: ShopProps) {
  const { filters, sort, setSort, pending, rows, rowsRef, more, href } = useShop(props);

  return (
    <div className="flex flex-col gap-5 md:gap-6">
      <div className="flex items-center gap-3">
        <nav aria-label="Product categories" className="-mx-4 px-4 md:mx-0 md:px-0 flex gap-2 overflow-x-auto no-scrollbar flex-1 min-w-0">
        {filters.map((c) => (
          <Link
            key={c.link.href}
            {...c.link}
            className={
              "shrink-0 px-3.5 py-1.5 rounded-full border font-sans text-label-md font-semibold transition-colors duration-[120ms] " +
              (c.link["aria-current"]
                ? "border-primary bg-surface-muted text-primary"
                : "border-control bg-surface-raised text-muted hover:text-heading hover:border-primary")
            }
          >
            {c.name}
          </Link>
        ))}
      </nav>
        <span className="shrink-0 flex items-center gap-2 font-sans text-label-md text-muted">
          <span className="hidden sm:inline">Sort</span>
          <Select
            aria-label="Sort products"
            value={sort}
            onChange={setSort}
            options={sorts}
            align="end"
            triggerClassName="inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border border-control bg-surface-raised px-3 font-sans text-label-md font-semibold text-heading focus-ring"
          />
        </span>
      </div>

      <FromStart page={props.shop.page} href={href} />
      <ul ref={rowsRef} aria-busy={pending} className="grid grid-cols-2 lg:grid-cols-3 gap-3 md:gap-6 transition-opacity duration-[120ms] aria-busy:opacity-60">
        {rows.map((p, i) => (
          <li key={p.id}>
            <ProductCard product={p} priority={i < 3} />
          </li>
        ))}
      </ul>
      {more.total === 0 && (
        <p className="font-sans text-body-md text-muted">
          {props.shop.category ? "No products in this category yet." : "No products here yet."}
        </p>
      )}
      <LoadMore more={more} noun="products" href={href} />
    </div>
  );
}

function ProductCard({ product: p, priority }: { product: ProductSummary; priority: boolean }) {
  return (
    <Link
      href={`/products/${p.slug}`}
      className={`${cls.card} group h-full overflow-hidden flex flex-col hover:border-primary transition-colors duration-[120ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}
    >
      <div className="relative aspect-[4/5] bg-surface-muted overflow-hidden">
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
          <h2 className="font-heading text-title-md font-semibold text-heading line-clamp-1">{p.title}</h2>
          <span className={`${cls.price} text-heading shrink-0`}>
            {money(p.price, p.currency)}
            {p.compare_at_price && (
              <s className="ml-1.5 text-muted font-normal">{money(p.compare_at_price, p.currency)}</s>
            )}
          </span>
        </div>
        <p className="hidden md:block font-sans text-body-sm text-muted">{p.summary}</p>
      </div>
    </Link>
  );
}
