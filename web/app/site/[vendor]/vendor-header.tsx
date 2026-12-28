import { notFound } from "next/navigation";
import { Suspense, type ComponentProps } from "react";
import { SiteHeader } from "@/components/site-header";
import { getVendor } from "@/lib/api";

type Props = { params: Promise<{ vendor: string }>; variant?: ComponentProps<typeof SiteHeader>["variant"] };

/** Header of every vendor-site page, so an unknown or inactive vendor is not found on all of them. */
export function VendorHeader(props: Props) {
  return (
    <Suspense fallback={<div className="h-14 md:h-16 border-b border-outline-variant" />}>
      <Header {...props} />
    </Suspense>
  );
}

async function Header({ params, variant }: Props) {
  const vendor = await getVendor((await params).vendor);
  if (!vendor) notFound();
  return <SiteHeader variant={variant} vendor={vendor} />;
}
