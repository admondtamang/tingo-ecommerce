import { Suspense } from "react";
import { SiteHeader } from "@/components/site-header";
import { PageContainer } from "@/components/ui";
import { VendorCard } from "@/components/vendor-page";
import { listVendors } from "@/lib/api";

export const metadata = { title: "Vendors" };

export default function VendorsPage() {
  return (
    <>
      <SiteHeader />
      <PageContainer className="flex flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h1 className="text-headline-lg md:text-display-md/[42px] font-bold">Vendors</h1>
          <p className="font-body text-body-md text-on-surface-variant">Independent shops on TINGO. One cart, Cash on Delivery for all of them.</p>
        </div>
        <Suspense fallback={<DirectorySkeleton />}>
          <Directory />
        </Suspense>
      </PageContainer>
    </>
  );
}

async function Directory() {
  const vendors = await listVendors();
  if (vendors.length === 0) {
    return <p className="font-body text-body-md text-on-surface-variant">No vendors yet.</p>;
  }
  return (
    <ul className="grid gap-3 md:gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {vendors.map((v) => (
        <li key={v.id}>
          <VendorCard vendor={v} />
        </li>
      ))}
    </ul>
  );
}

function DirectorySkeleton() {
  return (
    <div className="grid gap-3 md:gap-4 sm:grid-cols-2 lg:grid-cols-3 animate-pulse" aria-busy="true">
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="h-28 rounded-xl bg-surface-container" />
      ))}
    </div>
  );
}
