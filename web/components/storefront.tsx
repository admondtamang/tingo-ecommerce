"use client";

import Image from "next/image";
import Link from "next/link";
import { isRemote, money } from "@/lib/format";
import { sorts } from "@/lib/shop";
import type { ProductSummary } from "@/lib/types";
import { useShop, type ShopProps } from "@/lib/use-shop";
import { Card } from "./ds/card";
import { EmptyState } from "./ds/empty-state";
import { Box } from "./ds/icons";
import { Select } from "./ds/select";
import { FromStart, LoadMore } from "./load-more";

/**
 * Product grid with category filter and sort; more products load while scrolling.
 * On a vendor page (vendor) cards leave out the vendor name.
 */
export function Storefront(props: ShopProps) {
  const { filters, sort, setSort, pending, rows, rowsRef, more, href } = useShop(props);

  return (
    <div className="flex flex-col gap-4 font-sans text-body-1 text-body md:gap-6">
      <div className="flex items-center gap-3">
        <nav aria-label="Product categories" className="no-scrollbar -my-1 -ml-4 flex min-w-0 flex-1 gap-2 overflow-x-auto py-1 pl-4 md:-ml-1 md:pl-1">
          {filters.map((c) => (
            <Link
              key={c.link.href}
              {...c.link}
              className="inline-flex h-8 shrink-0 items-center rounded-full border border-control px-3.5 font-semibold text-body transition-colors duration-150 hover:border-control-hover hover:text-heading aria-[current=true]:border-primary aria-[current=true]:bg-primary-subtle aria-[current=true]:text-primary-hover focus-ring"
            >
              {c.name}
            </Link>
          ))}
        </nav>
        <Select aria-label="Sort products" value={sort} onChange={setSort} options={sorts} align="end" />
      </div>

      <FromStart page={props.shop.page} href={href} />
      <ul ref={rowsRef} aria-busy={pending} className="grid grid-cols-2 gap-3 transition-opacity duration-150 aria-busy:opacity-60 md:gap-6 lg:grid-cols-3">
        {rows.map((p, i) => (
          <li key={p.id}>
            <ProductCard product={p} priority={i < 3} showVendor={!props.vendor} />
          </li>
        ))}
      </ul>
      {more.total === 0 && (
        <Card>
          <EmptyState icon={Box} tone={props.shop.category ? "neutral" : "new"} title={props.shop.category ? "No products in this category yet" : "No products here yet"} />
        </Card>
      )}
      <LoadMore more={more} noun="products" href={href} />
    </div>
  );
}

function ProductCard({ product: p, priority, showVendor }: { product: ProductSummary; priority: boolean; showVendor: boolean }) {
  return (
    <Link
      href={`/products/${p.slug}`}
      className="group flex h-full flex-col overflow-hidden rounded-2xl border border-divider bg-surface-raised transition-colors duration-150 hover:border-control-hover focus-ring"
    >
      <div className="relative aspect-[4/5] overflow-hidden bg-surface-muted">
        <Image
          src={p.image_url}
          unoptimized={isRemote(p.image_url)}
          alt={`${p.title} in ${p.color}`}
          fill
          priority={priority}
          sizes="(min-width: 1024px) 380px, 50vw"
          className="object-cover transition-transform duration-200 group-hover:scale-[1.02] motion-reduce:transition-none"
        />
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3 md:p-4">
        <div className="flex flex-col gap-1 md:flex-row md:items-baseline md:justify-between md:gap-2">
          <h2 className="line-clamp-1 font-sans text-body-1 font-semibold text-heading">{p.title}</h2>
          <span className="shrink-0 text-heading tabular-nums">
            {money(p.price, p.currency)}
            {p.compare_at_price && <s className="ml-1.5 text-muted">{money(p.compare_at_price, p.currency)}</s>}
          </span>
        </div>
        {showVendor && <p className="line-clamp-1 text-caption-1 text-muted">{p.vendor.name}</p>}
        <p className="text-muted max-md:hidden">{p.summary}</p>
      </div>
    </Link>
  );
}
