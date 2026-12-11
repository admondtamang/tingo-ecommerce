import { Suspense } from "react";
import { SiteHeader } from "@/components/site-header";
import { Storefront } from "@/components/storefront";
import { PageContainer } from "@/components/ui";
import { listCategories, listProducts } from "@/lib/api";

export default function HomePage() {
  return (
    <>
      <SiteHeader />
      <PageContainer>
        <h1 className="sr-only">Shop all products</h1>
        <Suspense fallback={<GridSkeleton />}>
          <Catalog />
        </Suspense>
      </PageContainer>
    </>
  );
}

/** Live catalog: prices and availability are always fresh. */
async function Catalog() {
  const [products, categories] = await Promise.all([listProducts(), listCategories()]);
  return <Storefront products={products} categories={categories} />;
}

function GridSkeleton() {
  return (
    <div className="flex flex-col gap-6 animate-pulse" aria-busy="true">
      <div className="h-8 w-80 rounded-full bg-surface-container" />
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 md:gap-6">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="aspect-[4/5] rounded-xl bg-surface-container" />
        ))}
      </div>
    </div>
  );
}
