import { Suspense } from "react";
import { OrderView } from "@/components/order-view";
import { SiteHeader } from "@/components/site-header";
import { PageContainer } from "@/components/ui";

export const metadata = { title: "Order confirmed" };

export default function OrderPage(props: PageProps<"/orders/[number]">) {
  return (
    <>
      <SiteHeader variant="minimal" />
      <PageContainer>
        <Suspense fallback={<div className="h-96 rounded-xl bg-surface-container animate-pulse" />}>
          <OrderView params={props.params} />
        </Suspense>
      </PageContainer>
    </>
  );
}
