import { ProductDetails } from "@/components/product-details";
import { getProduct } from "@/lib/api";
import { VendorHeader } from "../../vendor-header";

export async function generateMetadata(props: PageProps<"/site/[vendor]/products/[slug]">) {
  const { vendor, slug } = await props.params;
  const product = await getProduct(slug);
  return { title: product?.vendor.slug === vendor ? product.title : "Product" };
}

export default function VendorSiteProductPage(props: PageProps<"/site/[vendor]/products/[slug]">) {
  return (
    <>
      <VendorHeader params={props.params} />
      <ProductDetails params={props.params} />
    </>
  );
}
