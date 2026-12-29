import type { Metadata } from "next";
import { Suspense } from "react";
import { ThemeScope } from "@/components/ds/portal";
import { getVendor } from "@/lib/api";

/** Pages of a vendor's own site. proxy.ts sends the vendor's hostname here. */
export async function generateMetadata(props: LayoutProps<"/site/[vendor]">): Promise<Metadata> {
  const vendor = await getVendor((await props.params).vendor);
  const name = vendor?.name ?? "Shop";
  return { title: { default: name, template: `%s · ${name}` }, description: vendor?.description || undefined };
}

export default function VendorSiteLayout(props: LayoutProps<"/site/[vendor]">) {
  return (
    <Suspense>
      <Themed {...props} />
    </Suspense>
  );
}

/** Everything inside takes the vendor's theme, menus and dialogs too: its values are in styles/vendor-themes.css. */
async function Themed({ params, children }: LayoutProps<"/site/[vendor]">) {
  const vendor = await getVendor((await params).vendor);
  return (
    <ThemeScope data-vendor-theme={vendor?.theme} className="flex-1 flex flex-col bg-surface-page text-heading font-sans">
      {children}
    </ThemeScope>
  );
}
