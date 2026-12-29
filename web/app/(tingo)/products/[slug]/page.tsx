import { ProductDetails } from "@/components/product-details";
import { SiteHeader } from "@/components/site-header";
import { getProduct } from "@/lib/api";

export async function generateMetadata(props: PageProps<"/products/[slug]">) {
  const product = await getProduct((await props.params).slug);
  return { title: product?.title ?? "Product" };
}

export default function ProductPage(props: PageProps<"/products/[slug]">) {
  return (
    <>
      <SiteHeader />
      <ProductDetails params={props.params} />
    </>
  );
}
