import { Suspense } from "react";
import { ProductEditView } from "@/components/admin/product-form-view";

export const metadata = { title: "Edit product" };

export default function PlatformProductPage(props: PageProps<"/admin/platform/v/[vendor]/products/[id]">) {
  return (
    <Suspense fallback={<div className="m-8 h-80 rounded-xl bg-surface-container animate-pulse" />}>
      <ProductEditView params={props.params} />
    </Suspense>
  );
}
