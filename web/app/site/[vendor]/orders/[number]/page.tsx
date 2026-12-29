import { Suspense } from "react";
import { OrderView } from "@/components/order-view";
import { PageContainer } from "@/components/ui";
import { VendorHeader } from "../../vendor-header";

export const metadata = { title: "Order confirmed" };

export default function VendorSiteOrderPage(props: PageProps<"/site/[vendor]/orders/[number]">) {
  return (
    <>
      <VendorHeader params={props.params} variant="minimal" />
      <PageContainer>
        <Suspense fallback={<div className="h-96 rounded-xl bg-surface-container animate-pulse" />}>
          <OrderView params={props.params} />
        </Suspense>
      </PageContainer>
    </>
  );
}
