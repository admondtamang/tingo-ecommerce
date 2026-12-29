import type { Metadata } from "next";
import { Figtree, Hepta_Slab } from "next/font/google";
import { Suspense } from "react";
import { getVendor } from "@/lib/api";

// Gallery theme. Not preloaded: Classic shops do not use them.
const heptaSlab = Hepta_Slab({ variable: "--font-hepta-slab", preload: false });
const figtree = Figtree({ variable: "--font-figtree", preload: false });

/** Pages of a vendor's own site. proxy.ts sends the vendor's hostname here. */
export async function generateMetadata(props: LayoutProps<"/site/[vendor]">): Promise<Metadata> {
  const vendor = await getVendor((await props.params).vendor);
  const name = vendor?.name ?? "Shop";
  // absolute: a default would still get the root layout's "· TINGO".
  return { title: { absolute: name, template: `%s · ${name}` }, description: vendor?.description || undefined };
}

export default function VendorSiteLayout(props: LayoutProps<"/site/[vendor]">) {
  return (
    <Suspense>
      <Themed {...props} />
    </Suspense>
  );
}

/** Everything inside takes the vendor's theme: its tokens are in globals.css. */
async function Themed({ params, children }: LayoutProps<"/site/[vendor]">) {
  const vendor = await getVendor((await params).vendor);
  return (
    <div data-theme={vendor?.theme} className={`${heptaSlab.variable} ${figtree.variable} flex-1 flex flex-col bg-surface text-on-surface font-body`}>
      {children}
    </div>
  );
}
