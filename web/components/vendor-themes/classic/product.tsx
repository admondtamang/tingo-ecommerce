import Link from "next/link";
import { ArrowLeft } from "@/components/ds/icons";
import type { ProductDetail } from "@/lib/types";
import { ProductGallery } from "../shared/product-gallery";
import { Purchase } from "../shared/purchase";

/** Classic product page: photos beside a card with the choices. */
export function ClassicProduct({ product }: { product: ProductDetail }) {
  return (
    <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 md:px-8 py-6 md:py-8 flex flex-col gap-6">
      <Link href="/" className="inline-flex items-center gap-1.5 self-start font-sans text-label-lg font-semibold text-muted hover:text-heading">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Back to products
      </Link>
      <div className="grid gap-6 md:gap-8 md:grid-cols-[1.15fr_1fr] items-start">
        <ProductGallery images={product.images ?? []} fallback={product.image_url} alt={`${product.title} in ${product.color}`} />
        <Purchase product={product} />
      </div>
    </main>
  );
}
