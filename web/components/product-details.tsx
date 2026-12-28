import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { getProduct } from "@/lib/api";
import { ProductGallery } from "./product-gallery";
import { ProductPurchase } from "./product-purchase";
import { PageContainer } from "./ui";

/** `vendor` is set on a vendor's own site: there, another vendor's product is not found. */
type Params = Promise<{ slug: string; vendor?: string }>;

/** Body of a product page, on TINGO and on vendor sites. */
export function ProductDetails({ params }: { params: Params }) {
  return (
    <PageContainer className="flex flex-col gap-6">
      <Link href="/" className="inline-flex items-center gap-1.5 self-start font-body text-label-lg font-semibold text-on-surface-variant hover:text-on-surface">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to products
      </Link>
      <Suspense fallback={<ProductSkeleton />}>
        <ProductContent params={params} />
      </Suspense>
    </PageContainer>
  );
}

/** Live product: stock per size is read on every request. */
async function ProductContent({ params }: { params: Params }) {
  const { slug, vendor } = await params;
  const product = await getProduct(slug);
  if (!product || (vendor && product.vendor.slug !== vendor)) notFound();
  return (
    <div className="grid gap-6 md:gap-8 md:grid-cols-[1.15fr_1fr] items-start">
      <ProductGallery images={product.images ?? []} fallback={product.image_url} alt={`${product.title} in ${product.color}`} />
      <ProductPurchase product={product} vendorSite={!!vendor} />
    </div>
  );
}

function ProductSkeleton() {
  return (
    <div className="grid gap-6 md:gap-8 md:grid-cols-[1.15fr_1fr] animate-pulse" aria-busy="true">
      <div className="aspect-[4/5] rounded-xl bg-surface-container" />
      <div className="h-[520px] rounded-xl bg-surface-container" />
    </div>
  );
}
