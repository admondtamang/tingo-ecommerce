import { Suspense } from "react";
import { AdminPage } from "@/components/admin/common";
import { OrderDetailView } from "@/components/admin/order-detail-view";
import { Skeleton } from "@/components/ds/spinner";

export const metadata = { title: "Order" };

export default function PlatformOrderPage(props: PageProps<"/admin/platform/v/[vendor]/orders/[id]">) {
  return (
    <Suspense fallback={<AdminPage narrow><Skeleton className="h-80" /></AdminPage>}>
      <OrderDetailView params={props.params} />
    </Suspense>
  );
}
