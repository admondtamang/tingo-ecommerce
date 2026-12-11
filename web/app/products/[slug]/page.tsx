import Image from "next/image";
import { isRemote } from "@/lib/format";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { ProductPurchase } from "@/components/product-purchase";
import { SiteHeader } from "@/components/site-header";
import { PageContainer } from "@/components/ui";
import { getProduct } from "@/lib/api";

export async function generateMetadata(props: PageProps<"/products/[slug]">) {
  const product = await getProduct((await props.params).slug);
  return { title: product?.title ?? "Product" };
}

export default function ProductPage(props: PageProps<"/products/[slug]">) {
  return (
    <>
      <SiteHeader />
      <PageContainer className="flex flex-col gap-6">
        <Link href="/" className="inline-flex items-center gap-1.5 self-start font-body text-label-lg font-semibold text-on-surface-variant hover:text-on-surface">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to products
        </Link>
        <Suspense fallback={<ProductSkeleton />}>
          <ProductContent params={props.params} />
        </Suspense>
      </PageContainer>
    </>
  );
}

/** Live product: stock per size is read on every request. */
async function ProductContent({ params }: { params: Promise<{ slug: string }> }) {
  const product = await getProduct((await params).slug);
  if (!product) notFound();
  return (
    <div className="grid gap-6 md:gap-8 md:grid-cols-[1.15fr_1fr] items-start">
      <div className="relative aspect-[4/5] rounded-xl overflow-hidden border border-outline-variant bg-surface-container-low">
        <Image src={product.image_url} unoptimized={isRemote(product.image_url)} alt={`${product.title} in ${product.color}`} fill priority sizes="(min-width: 768px) 640px, 100vw" className="object-cover" />
      </div>
      <ProductPurchase product={product} />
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
