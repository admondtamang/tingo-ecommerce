import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { PageContainer } from "@/components/ui";
import { VendorShop } from "@/components/vendor-shop";
import { getVendor } from "@/lib/api";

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
        <VendorShop slug={props.params.then((p) => p.slug)} />
      </PageContainer>
    </>
  );
}
