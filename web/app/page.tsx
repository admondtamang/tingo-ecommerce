import { SiteHeader } from "@/components/site-header";
import { Storefront } from "@/components/storefront";
import { PageContainer } from "@/components/ui";
import { listCategories, listProducts } from "@/lib/api";

export default async function HomePage() {
  const [products, categories] = await Promise.all([listProducts(), listCategories()]);
  return (
    <>
      <SiteHeader />
      <PageContainer>
        <h1 className="sr-only">Shop all products</h1>
        <Storefront products={products} categories={categories} />
      </PageContainer>
    </>
  );
}
