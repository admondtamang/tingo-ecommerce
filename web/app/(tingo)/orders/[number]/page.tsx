import { Suspense } from "react";
import { Skeleton } from "@/components/ds/spinner";
import { OrderView } from "@/components/order-view";
import { PageContainer } from "@/components/page-container";
import { SiteHeader } from "@/components/site-header";

export const metadata = { title: "Your order" };

export default function OrderPage(props: PageProps<"/orders/[number]">) {
  return (
    <>
      <SiteHeader variant="minimal" />
      <PageContainer>
        <Suspense fallback={<Skeleton className="h-96" />}>
          <OrderView params={props.params} />
        </Suspense>
      </PageContainer>
    </>
  );
}
