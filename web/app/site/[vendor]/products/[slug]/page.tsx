import { notFound } from "next/navigation";
import { GalleryFooter } from "@/components/gallery/footer";
import { GalleryProduct } from "@/components/gallery/product";
import { ProductDetails } from "@/components/product-details";
import { getProduct, getVendor } from "@/lib/api";
import { VendorHeader } from "../../vendor-header";

export async function generateMetadata(props: PageProps<"/site/[vendor]/products/[slug]">) {
  const { vendor, slug } = await props.params;
  const product = await getProduct(slug);
  return { title: product?.vendor.slug === vendor ? product.title : "Product" };
}

export default async function VendorSiteProductPage(props: PageProps<"/site/[vendor]/products/[slug]">) {
  const { vendor: vendorSlug, slug } = await props.params;
  const [vendor, product] = await Promise.all([getVendor(vendorSlug), getProduct(slug)]);
  // Another vendor's product does not exist on this site.
  if (!vendor || !product || product.vendor.slug !== vendor.slug) notFound();
  return (
    <>
      <VendorHeader params={props.params} />
      {vendor.theme === "gallery" ? (
        <>
          <GalleryProduct product={product} />
          <GalleryFooter vendor={vendor} />
        </>
      ) : (
        <ProductDetails params={props.params} />
      )}
    </>
  );
}
