import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getVendor } from "@/lib/api";
import { ClassicHeader } from "./classic/header";
import { GalleryHeader } from "./gallery/header";

/** Each step towards the order strips navigation to keep focus; "minimal" is the order page. */
export type VendorHeaderVariant = "store" | "cart" | "checkout" | "minimal";
type Props = { params: Promise<{ vendor: string }>; variant?: VendorHeaderVariant };

/** Header of every vendor-site page, so an unknown or inactive vendor is not found on all of them. */
export function VendorHeader(props: Props) {
  return (
    <Suspense fallback={<div className="h-14 md:h-16 border-b border-control" />}>
      <Header {...props} />
    </Suspense>
  );
}

async function Header({ params, variant }: Props) {
  const vendor = await getVendor((await params).vendor);
  if (!vendor) notFound();
  if (vendor.theme === "gallery") return <GalleryHeader variant={variant} vendor={vendor} />;
  return <ClassicHeader variant={variant} vendor={vendor} />;
}
