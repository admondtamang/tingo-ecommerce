"use client";

import { moreVendors } from "@/lib/api";
import { PER_PAGE } from "@/lib/shop";
import type { ListResponse, VendorSummary } from "@/lib/types";
import { useLoadMore } from "@/lib/use-load-more";
import { FromStart, LoadMore } from "./load-more";
import { VendorCard } from "./vendor-page";

const href = (page: number) => (page > 1 ? `/vendors?page=${page}` : "/vendors");

/** The cards on /vendors; more load while scrolling. */
export function VendorDirectory({ first }: { first: ListResponse<VendorSummary> }) {
  const { rows, rowsRef, more } = useLoadMore({ id: href(first.page), first, load: (page) => moreVendors({ page, per_page: PER_PAGE }), rowKey: (v) => v.id });
  return (
    <>
      <FromStart page={first.page} href={href} />
      <ul ref={rowsRef} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((v) => (
          <li key={v.id}>
            <VendorCard vendor={v} />
          </li>
        ))}
      </ul>
      <LoadMore more={more} noun="vendors" href={href} />
    </>
  );
}
