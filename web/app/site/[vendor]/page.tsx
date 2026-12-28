import { PageContainer } from "@/components/ui";
import { VendorShop } from "@/components/vendor-shop";
import { VendorHeader } from "./vendor-header";

export default function VendorSitePage(props: PageProps<"/site/[vendor]">) {
  return (
    <>
      <VendorHeader params={props.params} />
      <PageContainer className="flex flex-col gap-6">
        <VendorShop slug={props.params.then((p) => p.vendor)} />
      </PageContainer>
    </>
  );
}
