import { ButtonLink } from "@/components/ds/button";
import { ArrowLeft } from "@/components/ds/icons";
import { PageContainer } from "@/components/page-container";
import { SiteHeader } from "@/components/site-header";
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
      <PageContainer className="flex flex-col gap-4">
        <ButtonLink href="/vendors" variant="tertiary" size="sm" icon={ArrowLeft} className="-ml-3 self-start">
          All vendors
        </ButtonLink>
        <VendorShop slug={props.params.then((p) => p.slug)} />
      </PageContainer>
    </>
  );
}
