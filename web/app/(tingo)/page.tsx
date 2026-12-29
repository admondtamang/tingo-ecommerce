import { Suspense } from "react";
import { Skeleton } from "@/components/ds/spinner";
import { PageContainer } from "@/components/page-container";
import { SiteHeader } from "@/components/site-header";
import { Storefront } from "@/components/storefront";
import { listCategories, listProducts } from "@/lib/api";
import { readShop, shopParams } from "@/lib/shop";

export default function HomePage({ searchParams }: PageProps<"/">) {
  return (
    <>
      <SiteHeader />
      <PageContainer>
        <h1 className="sr-only">Shop all products</h1>
        <Suspense fallback={<GridSkeleton />}>
          <Catalog searchParams={searchParams} />
        </Suspense>
      </PageContainer>
    </>
  );
}

/** Live catalog: prices and availability are always fresh. */
async function Catalog({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  const shop = readShop(await searchParams);
  const [products, categories] = await Promise.all([listProducts(shopParams(shop)), listCategories()]);
  return <Storefront products={products} categories={categories} shop={shop} path="/" />;
}

function GridSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <Skeleton className="h-9 w-80 max-w-full" />
      <div className="grid grid-cols-2 gap-3 md:gap-6 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="aspect-[4/5]" />
        ))}
      </div>
    </div>
  );
}
