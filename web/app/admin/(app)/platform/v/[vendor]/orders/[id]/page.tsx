import { Suspense } from "react";
import { OrderDetailView } from "@/components/admin/order-detail-view";

export const metadata = { title: "Order" };

export default function PlatformOrderPage(props: PageProps<"/admin/platform/v/[vendor]/orders/[id]">) {
  return (
    <Suspense fallback={<div className="m-8 h-80 rounded-xl bg-surface-container animate-pulse" />}>
      <OrderDetailView params={props.params} />
    </Suspense>
  );
}
