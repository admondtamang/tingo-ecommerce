"use client";

import Image from "next/image";
import Link from "next/link";
import { isRemote, money } from "@/lib/format";
import type { Category, ProductSummary } from "@/lib/types";
import { useProductFilter, type Sort } from "../storefront";

/** Gallery product grid: no boxes; with enough products the first one is shown large. */
export function GalleryShop({ products, categories }: { products: ProductSummary[]; categories: Category[] }) {
  const { filters, active, setActive, sort, setSort, visible } = useProductFilter(products, categories, true);
  // One, two and four products fill two columns; other counts get three, led by a large one.
  const lead = visible.length === 3 || visible.length > 4;

  return (
    <section id="shop" aria-labelledby="shop-heading" className="mt-20 md:mt-36 scroll-mt-24">
      <h2 id="shop-heading" className="gallery-headline text-center font-headline font-extralight text-[36px]/[42px] md:text-[56px]/[62px] tracking-[-0.02em]">
        The collection
      </h2>
      <div className="mt-6 md:mt-8 flex flex-wrap items-center justify-center gap-2">
        {filters.length > 2 &&
          filters.map((c) => (
            <button
              key={c.slug}
              type="button"
              aria-pressed={c.slug === active}
              onClick={() => setActive(c.slug)}
              className="h-10 rounded-button border border-outline px-5 font-body text-body-md font-medium text-on-surface hover:border-primary aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {c.name}
            </button>
          ))}
        {products.length > 4 && (
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as Sort)}
            aria-label="Sort products"
            className="h-10 rounded-button border border-outline-variant bg-surface px-4 font-body text-body-md text-on-surface-variant focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <option value="new">Newest</option>
            <option value="price-asc">Price: low to high</option>
            <option value="price-desc">Price: high to low</option>
          </select>
        )}
      </div>

      <ul className={`mt-8 md:mt-12 grid grid-cols-2 gap-x-3 gap-y-8 md:gap-x-6 md:gap-y-12 ${lead ? "md:grid-cols-3" : ""}`}>
        {visible.map((p, i) => (
          <li key={p.id} className={lead && i === 0 ? "col-span-2 md:row-span-2" : ""}>
            <Product product={p} large={lead && i === 0} />
          </li>
        ))}
      </ul>
      {visible.length === 0 && <p className="mt-10 text-center font-body text-body-lg text-on-surface-variant">No products here yet.</p>}
    </section>
  );
}

function Product({ product: p, large }: { product: ProductSummary; large: boolean }) {
  return (
    <Link href={`/products/${p.slug}`} className="group flex h-full flex-col gap-3 md:gap-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary">
      <div className={`relative overflow-hidden bg-surface-container-low aspect-[4/5] ${large ? "md:aspect-auto md:flex-1" : ""}`}>
        <Image
          src={p.image_url}
          unoptimized={isRemote(p.image_url)}
          alt={`${p.title} in ${p.color}`}
          fill
          sizes={large ? "(min-width: 768px) 900px, 100vw" : "(min-width: 768px) 680px, 50vw"}
          className="object-cover"
        />
      </div>
      <div className="flex flex-col gap-0.5">
        <h3 className="text-[17px]/[24px] md:text-[20px]/[28px] group-hover:text-primary">{p.title}</h3>
        <p className="font-body text-body-md md:text-body-lg text-on-surface-variant line-clamp-2">{p.summary}</p>
        <p className="mt-1 font-body text-body-lg tabular-nums">
          {money(p.price, p.currency)}
          {p.compare_at_price && <s className="ml-2 text-on-surface-variant">{money(p.compare_at_price, p.currency)}</s>}
        </p>
      </div>
    </Link>
  );
}
