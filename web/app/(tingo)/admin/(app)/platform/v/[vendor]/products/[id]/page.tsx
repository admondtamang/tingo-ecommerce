import { Suspense } from "react";
import { ProductEditView } from "@/components/admin/product-form-view";
import { Skeleton } from "@/components/ds/spinner";

export const metadata = { title: "Edit product" };

export default function PlatformProductPage(props: PageProps<"/admin/platform/v/[vendor]/products/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="m-4 h-80 md:m-6" />}>
      <ProductEditView params={props.params} />
    </Suspense>
  );
}
