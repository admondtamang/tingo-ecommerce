import { Suspense } from "react";
import { OrderView } from "@/components/order-view";
import { PageContainer } from "@/components/page-container";
import { VendorHeader } from "@/components/vendor-themes/header";

export const metadata = { title: "Your order" };

export default function VendorSiteOrderPage(props: PageProps<"/site/[vendor]/orders/[number]">) {
  return (
    <>
      <VendorHeader params={props.params} variant="minimal" />
      <PageContainer>
        <Suspense fallback={<div className="h-96 rounded-xl bg-surface-neutral animate-pulse" />}>
          <OrderView params={props.params} />
        </Suspense>
      </PageContainer>
    </>
  );
}
