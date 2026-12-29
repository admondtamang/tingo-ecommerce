import Image from "next/image";
import { Location, Truck, Wallet } from "@/components/ds/icons";
import { listCategories, listProducts } from "@/lib/api";
import { dispatchText, isRemote } from "@/lib/format";
import { shopParams, type Shop } from "@/lib/shop";
import type { VendorProfile } from "@/lib/types";
import { cls } from "../shared/styles";
import { VendorLogo } from "../shared/vendor-logo";
import { ClassicShop } from "./shop";

/** Classic home: the vendor's banner and facts, then a grid of products. Live prices and stock on every request. */
export async function ClassicHome({ vendor, shop }: { vendor: VendorProfile; shop: Shop }) {
  const [products, categories] = await Promise.all([listProducts(shopParams(shop, vendor.slug)), listCategories(vendor.slug)]);
  return (
    <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 md:px-8 py-6 md:py-8 flex flex-col gap-6">
      <Hero vendor={vendor} />
      <ClassicShop products={products} categories={categories} shop={shop} path="/" vendor={vendor.slug} />
    </main>
  );
}

/** Banner, logo, name and facts. */
function Hero({ vendor }: { vendor: VendorProfile }) {
  return (
    <section className={`${cls.card} overflow-hidden`}>
      <div className="relative h-36 md:h-56 bg-gradient-to-br from-primary to-primary-deep">
        {vendor.banner_url && (
          <Image
            src={vendor.banner_url}
            unoptimized={isRemote(vendor.banner_url)}
            alt=""
            fill
            priority
            sizes="(min-width: 1200px) 1136px, 100vw"
            className="object-cover"
          />
        )}
      </div>
      <div className="px-4 md:px-8 pb-5 md:pb-6 flex flex-col gap-3">
        <div className="relative -mt-10 md:-mt-12 flex items-end gap-4">
          <span className="inline-flex rounded-2xl bg-surface-raised p-1">
            <VendorLogo vendor={vendor} size="lg" />
          </span>
        </div>
        <h1 className="text-headline-lg md:text-display-md/[42px] font-bold">{vendor.name}</h1>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 font-sans text-body-sm text-muted">
          {vendor.location && (
            <li className="inline-flex items-center gap-1.5">
              <Location className="size-4" aria-hidden="true" />
              {vendor.location}
            </li>
          )}
          <li className="inline-flex items-center gap-1.5">
            <Truck className="size-4" aria-hidden="true" />
            {dispatchText[vendor.dispatch_sla]}
          </li>
          {vendor.cod_enabled && (
            <li className="inline-flex items-center gap-1.5">
              <Wallet className="size-4" aria-hidden="true" />
              Cash on Delivery
            </li>
          )}
        </ul>
        {vendor.description && <p className="max-w-3xl font-sans text-body-lg text-muted">{vendor.description}</p>}
      </div>
    </section>
  );
}
