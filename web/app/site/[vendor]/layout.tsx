import type { Metadata } from "next";
import { getVendor } from "@/lib/api";

/** Pages of a vendor's own site. proxy.ts sends the vendor's hostname here. */
export async function generateMetadata(props: LayoutProps<"/site/[vendor]">): Promise<Metadata> {
  const vendor = await getVendor((await props.params).vendor);
  const name = vendor?.name ?? "Shop";
  // absolute: a default would still get the root layout's "· TINGO".
  return { title: { absolute: name, template: `%s · ${name}` }, description: vendor?.description || undefined };
}

export default function VendorSiteLayout({ children }: LayoutProps<"/site/[vendor]">) {
  return children;
}
