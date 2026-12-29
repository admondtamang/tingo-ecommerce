import { Suspense } from "react";
import { AdminPage } from "@/components/admin/common";
import { PrimaryOrderView } from "@/components/admin/primary-order-view";
import { Skeleton } from "@/components/ds/spinner";

export const metadata = { title: "Order" };

export default function Page(props: PageProps<"/admin/platform/orders/[number]">) {
  return (
    <Suspense fallback={<AdminPage narrow><Skeleton className="h-80" /></AdminPage>}>
      <PrimaryOrderView params={props.params} />
    </Suspense>
  );
}
