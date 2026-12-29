"use client";

import Image from "next/image";
import Link from "next/link";
import { Select } from "@/components/ds/select";
import { FromStart, LoadMore } from "@/components/load-more";
import { isRemote, money } from "@/lib/format";
import { sorts } from "@/lib/shop";
import type { ProductSummary } from "@/lib/types";
import { useShop, type ShopProps } from "@/lib/use-shop";

/** Gallery product grid: no boxes; with enough products the first one is shown large. */
export function GalleryShop({ count, ...props }: ShopProps & { /** Products in the whole shop. */ count: number }) {
  const { filters, sort, setSort, pending, rows, rowsRef, more, href } = useShop(props);
  // One, two and four products fill two columns; other counts get three, led by a large one. From the total, so the
  // grid stays as it is when more products load.
  const lead = more.total === 3 || more.total > 4;

  return (
    <section id="shop" aria-labelledby="shop-heading" className="mt-20 md:mt-36 scroll-mt-24">
      <h2 id="shop-heading" className="gallery-headline text-center font-heading font-extralight text-[36px]/[42px] md:text-[56px]/[62px] tracking-[-0.02em]">
        The collection
      </h2>
      <div className="mt-6 md:mt-8 flex flex-wrap items-center justify-center gap-2">
        {filters.length > 2 &&
          filters.map((c) => (
            <Link
              key={c.link.href}
              {...c.link}
              className="inline-flex h-10 items-center rounded-button border border-control-hover px-5 font-sans text-body-md font-medium text-heading hover:border-primary aria-[current=true]:border-primary aria-[current=true]:bg-primary aria-[current=true]:text-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {c.name}
            </Link>
          ))}
        {count > 4 && (
          <Select
            aria-label="Sort products"
            value={sort}
            onChange={setSort}
            options={sorts}
            triggerClassName="inline-flex h-10 cursor-pointer items-center gap-2 rounded-button border border-control bg-surface-page px-4 font-sans text-body-md text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          />
        )}
      </div>

      <div className="mt-4 flex justify-center">
        <FromStart page={props.shop.page} href={href} />
      </div>
      <ul ref={rowsRef} aria-busy={pending} className={`mt-4 md:mt-8 grid grid-cols-2 gap-x-3 gap-y-8 transition-opacity duration-150 aria-busy:opacity-60 md:gap-x-6 md:gap-y-12 ${lead ? "md:grid-cols-3" : ""}`}>
        {rows.map((p, i) => (
          <li key={p.id} className={lead && i === 0 ? "col-span-2 md:row-span-2" : ""}>
            <Product product={p} large={lead && i === 0} />
          </li>
        ))}
      </ul>
      {more.total === 0 && <p className="mt-10 text-center font-sans text-body-lg text-muted">No products here yet.</p>}
      <LoadMore more={more} noun="products" href={href} className="mt-10 md:mt-16" />
    </section>
  );
}

function Product({ product: p, large }: { product: ProductSummary; large: boolean }) {
  return (
    <Link href={`/products/${p.slug}`} className="group flex h-full flex-col gap-3 md:gap-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary">
      <div className={`relative overflow-hidden bg-surface-muted aspect-[4/5] ${large ? "md:aspect-auto md:flex-1" : ""}`}>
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
        <p className="font-sans text-body-md md:text-body-lg text-muted line-clamp-2">{p.summary}</p>
        <p className="mt-1 font-sans text-body-lg tabular-nums">
          {money(p.price, p.currency)}
          {p.compare_at_price && <s className="ml-2 text-muted">{money(p.compare_at_price, p.currency)}</s>}
        </p>
      </div>
    </Link>
  );
}
