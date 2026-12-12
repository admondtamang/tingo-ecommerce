import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { Storefront } from "@/components/storefront";
import { PageContainer } from "@/components/ui";
import { VendorHero } from "@/components/vendor-page";
import { getVendor, listCategories, listProducts } from "@/lib/api";

export async function generateMetadata(props: PageProps<"/vendors/[slug]">) {
  const vendor = await getVendor((await props.params).slug);
  return { title: vendor?.name ?? "Vendor", description: vendor?.description || undefined };
}

export default function VendorPage(props: PageProps<"/vendors/[slug]">) {
  return (
    <>
      <SiteHeader />
      <PageContainer className="flex flex-col gap-6">
        <Link href="/vendors" className="inline-flex items-center gap-1.5 self-start font-body text-label-lg font-semibold text-on-surface-variant hover:text-on-surface">
          <ArrowLeft className="size-4" aria-hidden="true" />
          All vendors
        </Link>
        <Suspense fallback={<VendorSkeleton />}>
          <VendorContent params={props.params} />
        </Suspense>
      </PageContainer>
    </>
  );
}

/** Live: the vendor's active products, prices and stock on every request. */
async function VendorContent({ params }: { params: Promise<{ slug: string }> }) {
  const slug = (await params).slug;
  const [vendor, products, categories] = await Promise.all([getVendor(slug), listProducts({ vendor: slug }), listCategories()]);
  if (!vendor) notFound();
  return (
    <>
      <VendorHero vendor={vendor} />
      <Storefront products={products} categories={categories} vendorPage />
    </>
  );
}

function VendorSkeleton() {
  return (
    <div className="flex flex-col gap-6 animate-pulse" aria-busy="true">
      <div className="h-80 rounded-xl bg-surface-container" />
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 md:gap-6">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="aspect-[4/5] rounded-xl bg-surface-container" />
        ))}
      </div>
    </div>
  );
}
