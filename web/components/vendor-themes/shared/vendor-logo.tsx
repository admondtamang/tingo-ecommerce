import Image from "next/image";
import { initials, isRemote } from "@/lib/format";
import type { VendorSummary } from "@/lib/types";

/** The vendor's logo, or its initials when it has none. */
export function VendorLogo({ vendor, size }: { vendor: Pick<VendorSummary, "name" | "logo_url">; size: "sm" | "md" | "lg" }) {
  const box = { sm: "size-8 text-label-lg", md: "size-14 text-title-lg", lg: "size-20 md:size-24 text-headline-md" }[size];
  if (vendor.logo_url) {
    return (
      <span className={`${box} relative block shrink-0 overflow-hidden rounded-xl border border-control bg-surface-raised`}>
        <Image src={vendor.logo_url} unoptimized={isRemote(vendor.logo_url)} alt="" fill sizes="96px" className="object-contain" />
      </span>
    );
  }
  return (
    <span aria-hidden="true" className={`${box} shrink-0 grid place-items-center rounded-xl bg-primary text-on-primary font-heading font-semibold`}>
      {initials(vendor.name)}
    </span>
  );
}
