import type { ProductDetail } from "@/lib/types";
import { ProductGallery } from "../product-gallery";
import { ProductPurchase } from "../product-purchase";

/** Gallery product page: the photo first, the choices beside it with no box. */
export function GalleryProduct({ product }: { product: ProductDetail }) {
  return (
    <main className="flex-1 w-full mx-auto max-w-[1440px] px-4 md:px-8 pb-20 md:pb-32 grid gap-8 md:grid-cols-[1.2fr_1fr] md:gap-12 lg:gap-20 items-start">
      <ProductGallery images={product.images ?? []} fallback={product.image_url} alt={`${product.title} in ${product.color}`} />
      <ProductPurchase product={product} vendorSite className="md:sticky md:top-28 max-w-[520px]" />
    </main>
  );
}
