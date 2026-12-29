import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getVendor, listCategories, listProducts } from "@/lib/api";
import { readShop, shopParams } from "@/lib/shop";
import { Skeleton } from "./ds/spinner";
import { Storefront } from "./storefront";
import { VendorHero } from "./vendor-page";

/** A vendor's banner, facts and products on TINGO (/vendors/[slug]). */
export function VendorShop(props: PageProps<"/vendors/[slug]">) {
  return (
    <Suspense fallback={<VendorSkeleton />}>
      <VendorContent {...props} />
    </Suspense>
  );
}

/** Live: the vendor's active products, prices and stock on every request. */
async function VendorContent({ params, searchParams }: PageProps<"/vendors/[slug]">) {
  const [{ slug }, search] = await Promise.all([params, searchParams]);
  const shop = readShop(search);
  const [vendor, products, categories] = await Promise.all([getVendor(slug), listProducts(shopParams(shop, slug)), listCategories(slug)]);
  if (!vendor) notFound();
  return (
    <>
      <VendorHero vendor={vendor} />
      <Storefront products={products} categories={categories} shop={shop} path={`/vendors/${slug}`} vendor={slug} />
    </>
  );
}

function VendorSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <Skeleton className="h-80" />
      <div className="grid grid-cols-2 gap-3 md:gap-6 lg:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="aspect-[4/5]" />
        ))}
      </div>
    </div>
  );
}
