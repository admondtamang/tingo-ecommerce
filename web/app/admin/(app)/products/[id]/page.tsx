import { Suspense } from "react";
import { ProductEditView } from "@/components/admin/product-form-view";

export const metadata = { title: "Edit product" };

export default function EditProductPage(props: PageProps<"/admin/products/[id]">) {
  return (
    <Suspense fallback={<div className="m-8 h-80 rounded-xl bg-surface-container animate-pulse" />}>
      <ProductEditView params={props.params} />
    </Suspense>
  );
}
