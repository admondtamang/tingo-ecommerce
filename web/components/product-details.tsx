import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getProduct } from "@/lib/api";
import { ButtonLink } from "./ds/button";
import { ArrowLeft } from "./ds/icons";
import { Skeleton } from "./ds/spinner";
import { PageContainer } from "./page-container";
import { ProductGallery } from "./product-gallery";
import { ProductPurchase } from "./product-purchase";

type Params = Promise<{ slug: string }>;

/** Body of a product page. */
export function ProductDetails({ params }: { params: Params }) {
  return (
    <PageContainer className="flex flex-col gap-4">
      <ButtonLink href="/" variant="tertiary" size="sm" icon={ArrowLeft} className="-ml-3 self-start">
        Back to products
      </ButtonLink>
      <Suspense fallback={<ProductSkeleton />}>
        <ProductContent params={params} />
      </Suspense>
    </PageContainer>
  );
}

/** Live product: stock per size is read on every request. */
async function ProductContent({ params }: { params: Params }) {
  const { slug } = await params;
  const product = await getProduct(slug);
  if (!product) notFound();
  return (
    <div className="grid items-start gap-6 md:grid-cols-[1.15fr_1fr] md:gap-8">
      <ProductGallery images={product.images ?? []} fallback={product.image_url} alt={`${product.title} in ${product.color}`} />
      <ProductPurchase product={product} />
    </div>
  );
}

function ProductSkeleton() {
  return (
    <div className="grid gap-6 md:grid-cols-[1.15fr_1fr] md:gap-8" aria-busy="true">
      <Skeleton className="aspect-[4/5]" />
      <Skeleton className="h-[520px]" />
    </div>
  );
}
