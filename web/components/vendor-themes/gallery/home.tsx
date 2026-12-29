import Image from "next/image";
import { dispatchText, isRemote } from "@/lib/format";
import { listCategories, listProducts } from "@/lib/api";
import { shopParams, type Shop } from "@/lib/shop";
import type { VendorProfile } from "@/lib/types";
import { cls } from "../shared/styles";
import { GalleryShop } from "./shop";

/** The first sentence of the About text opens the page; the rest introduces the shop. */
function words(vendor: VendorProfile) {
  const about = vendor.description.trim();
  const [first] = new Intl.Segmenter("en", { granularity: "sentence" }).segment(about);
  const headline = first?.segment.trim() ?? "";
  // Too long to set large: the name opens the page and the text stays whole.
  if (!headline || headline.length > 90) return { headline: vendor.name, intro: about };
  return { headline, intro: about.slice(first.segment.length).trim() };
}

function Photo({ src, sizes, className, priority }: { src: string; sizes: string; className: string; priority?: boolean }) {
  return (
    <div className={`relative overflow-hidden bg-surface-muted ${className}`}>
      <Image src={src} unoptimized={isRemote(src)} alt="" fill priority={priority} sizes={sizes} className="object-cover" />
    </div>
  );
}

/** Gallery home: photos, headline, facts, products, more photos. */
export async function GalleryHome({ vendor, shop }: { vendor: VendorProfile; shop: Shop }) {
  // Without photos of its own, the shop opens with its banner and newest products.
  const own = vendor.photos.length > 0;
  const [products, categories, newest] = await Promise.all([
    listProducts(shopParams(shop, vendor.slug)),
    listCategories(vendor.slug),
    own ? null : listProducts({ vendor: vendor.slug, sort: "-created_at", per_page: 3 }),
  ]);
  const photos = !newest ? vendor.photos : [...new Set([vendor.banner_url, ...newest.items.map((p) => p.image_url)])].filter(Boolean).slice(0, 3);
  const opening = photos.slice(0, 3);
  const more = photos.slice(3);
  // On phones the first photo takes the full width, except in a pair: the second would stand next to a hole.
  const wide = (i: number) => i === 0 && opening.length !== 2;
  const { headline, intro } = words(vendor);
  const facts = [vendor.location, dispatchText[vendor.dispatch_sla], vendor.cod_enabled ? "Cash on Delivery" : ""].filter(Boolean);

  return (
    <main className="flex-1 w-full mx-auto max-w-[1440px] px-4 md:px-8 pb-20 md:pb-32">
      {opening.length > 0 && (
        <div className="grid grid-cols-2 md:auto-cols-fr md:grid-flow-col md:grid-cols-none">
          {opening.map((src, i) => (
            <Photo
              key={src}
              src={src}
              priority
              sizes={`(min-width: 768px) ${Math.round(1380 / opening.length)}px, ${wide(i) ? 100 : 50}vw`}
              className={wide(i) ? `col-span-2 aspect-square md:col-span-1 ${opening.length === 1 ? "md:aspect-[16/9]" : "md:aspect-[4/5]"}` : "aspect-[4/5]"}
            />
          ))}
        </div>
      )}

      <div className="mt-6 md:mt-10 flex flex-col items-start gap-6 md:flex-row md:items-end md:justify-between">
        <h1 className="max-w-[22ch] text-balance font-extralight text-[clamp(38px,6vw,84px)] leading-[1.06] tracking-[-0.02em]">{headline}</h1>
        <a href="#shop" className={`${cls.btnSecondary} h-12 px-7 shrink-0 md:mb-2`}>
          Shop all
        </a>
      </div>

      <section className="mx-auto mt-20 md:mt-36 max-w-[760px] flex flex-col items-center gap-7 text-center">
        {intro && <p className="text-balance font-sans text-[20px]/[30px] md:text-[24px]/[36px] whitespace-pre-line">{intro}</p>}
        <ul className="flex flex-wrap justify-center gap-y-2 font-sans text-body-lg text-muted">
          {facts.map((f) => (
            <li key={f} className="px-4 md:px-6 border-l border-control first:border-l-0">
              {f}
            </li>
          ))}
        </ul>
      </section>

      <GalleryShop products={products} categories={categories} shop={shop} path="/" vendor={vendor.slug} count={vendor.product_count} />

      {more.length > 0 && (
        <div className="mt-20 md:mt-32 flex gap-3 md:gap-6 overflow-x-auto snap-x no-scrollbar -mx-4 px-4 md:mx-0 md:px-0">
          {more.map((src) => (
            <Photo key={src} src={src} sizes="(min-width: 768px) 440px, 75vw" className="aspect-[3/4] flex-none w-[75vw] snap-center md:w-auto md:flex-1" />
          ))}
        </div>
      )}
    </main>
  );
}
