import { Suspense } from "react";
import { Card } from "@/components/ds/card";
import { EmptyState } from "@/components/ds/empty-state";
import { Shop } from "@/components/ds/icons";
import { Skeleton } from "@/components/ds/spinner";
import { PageContainer } from "@/components/page-container";
import { SiteHeader } from "@/components/site-header";
import { VendorCard } from "@/components/vendor-page";
import { listVendors } from "@/lib/api";

export const metadata = { title: "Vendors" };

export default function VendorsPage() {
  return (
    <>
      <SiteHeader />
      <PageContainer className="flex flex-col gap-6">
        <div className="flex flex-col gap-1 font-sans text-body-1">
          <h1 className="font-heading text-h4 text-heading">Vendors</h1>
          <p className="text-muted">Independent shops on TINGO. One cart, Cash on Delivery for all of them.</p>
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
    return (
      <Card>
        <EmptyState icon={Shop} title="No vendors yet">
          Shops appear here as soon as they open.
        </EmptyState>
      </Card>
    );
  }
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-28" />
      ))}
    </div>
  );
}
