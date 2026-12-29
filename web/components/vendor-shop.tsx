import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getVendor, listCategories, listProducts } from "@/lib/api";
import { Storefront } from "./storefront";
import { VendorHero } from "./vendor-page";

/** A vendor's banner, facts and products: /vendors/[slug] on TINGO, / on the vendor's own site. */
export function VendorShop({ slug }: { slug: Promise<string> }) {
  return (
    <Suspense fallback={<VendorSkeleton />}>
      <VendorContent slug={slug} />
    </Suspense>
  );
}

/** Live: the vendor's active products, prices and stock on every request. */
async function VendorContent({ slug: slugPromise }: { slug: Promise<string> }) {
  const slug = await slugPromise;
  const [vendor, products, categories] = await Promise.all([getVendor(slug), listProducts({ vendor: slug }), listCategories()]);
  if (!vendor) notFound();
  return (
    <>
      <VendorHero vendor={vendor} />
      <Storefront products={products} categories={categories} vendorPage />
    </>
  );
}

function VendorSkeleton() {
  return (
    <div className="flex flex-col gap-6 animate-pulse" aria-busy="true">
      <div className="h-80 rounded-xl bg-surface-container" />
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 md:gap-6">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="aspect-[4/5] rounded-xl bg-surface-container" />
        ))}
      </div>
    </div>
  );
}
