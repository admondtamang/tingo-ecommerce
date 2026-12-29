import { Suspense } from "react";
import { PrimaryOrderView } from "@/components/admin/primary-order-view";

export const metadata = { title: "Order" };

export default function Page(props: PageProps<"/admin/platform/orders/[number]">) {
  return (
    <Suspense fallback={<div className="m-8 h-80 rounded-xl bg-surface-container animate-pulse" />}>
      <PrimaryOrderView params={props.params} />
    </Suspense>
  );
}
