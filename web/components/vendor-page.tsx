import Image from "next/image";
import Link from "next/link";
import { MapPin, Truck, Wallet } from "lucide-react";
import { isRemote } from "@/lib/format";
import type { VendorProfile, VendorSummary } from "@/lib/types";
import { cls } from "./ui";

export const dispatch = { "24h": "Ships within 24 hours", "48h": "Ships within 48 hours", "3-5d": "Ships in 3–5 days" } as const;

/** The vendor's logo, or its initials when it has none. */
export function VendorLogo({ vendor, size }: { vendor: Pick<VendorSummary, "name" | "logo_url">; size: "sm" | "md" | "lg" }) {
  const box = { sm: "size-8 text-label-lg", md: "size-14 text-title-lg", lg: "size-20 md:size-24 text-headline-md" }[size];
  if (vendor.logo_url) {
    return (
      <span className={`${box} relative block shrink-0 overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest`}>
        <Image src={vendor.logo_url} unoptimized={isRemote(vendor.logo_url)} alt="" fill sizes="96px" className="object-contain" />
      </span>
    );
  }
  const initials = vendor.name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z0-9]/.test(w))
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");
  return (
    <span aria-hidden="true" className={`${box} shrink-0 grid place-items-center rounded-xl bg-primary text-on-primary font-headline font-semibold`}>
      {initials}
    </span>
  );
}

/** Banner, logo, name and facts at the top of a vendor page. */
export function VendorHero({ vendor }: { vendor: VendorProfile }) {
  return (
    <section className={`${cls.card} overflow-hidden`}>
      <div className="relative h-36 md:h-56 bg-gradient-to-br from-primary to-secondary">
        {vendor.banner_url && (
          <Image
            src={vendor.banner_url}
            unoptimized={isRemote(vendor.banner_url)}
            alt=""
            fill
            priority
            sizes="(min-width: 1200px) 1136px, 100vw"
            className="object-cover"
          />
        )}
      </div>
      <div className="px-4 md:px-8 pb-5 md:pb-6 flex flex-col gap-3">
        <div className="relative -mt-10 md:-mt-12 flex items-end gap-4">
          <span className="inline-flex rounded-2xl bg-surface-container-lowest p-1">
            <VendorLogo vendor={vendor} size="lg" />
          </span>
        </div>
        <h1 className="text-headline-lg md:text-display-md/[42px] font-bold">{vendor.name}</h1>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 font-body text-body-sm text-on-surface-variant">
          {vendor.location && (
            <li className="inline-flex items-center gap-1.5">
              <MapPin className="size-4" aria-hidden="true" />
              {vendor.location}
            </li>
          )}
          <li className="inline-flex items-center gap-1.5">
            <Truck className="size-4" aria-hidden="true" />
            {dispatch[vendor.dispatch_sla]}
          </li>
          {vendor.cod_enabled && (
            <li className="inline-flex items-center gap-1.5">
              <Wallet className="size-4" aria-hidden="true" />
              Cash on Delivery
            </li>
          )}
        </ul>
        {vendor.description && <p className="max-w-3xl font-body text-body-lg text-on-surface-variant">{vendor.description}</p>}
      </div>
    </section>
  );
}

/** One vendor in the directory. */
export function VendorCard({ vendor }: { vendor: VendorSummary }) {
  return (
    <Link
      href={`/vendors/${vendor.slug}`}
      className={`${cls.card} h-full p-4 md:p-5 flex gap-4 hover:border-primary transition-colors duration-[120ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}
    >
      <VendorLogo vendor={vendor} size="md" />
      <span className="min-w-0 flex flex-col gap-1">
        <span className="font-headline text-title-md font-semibold text-on-surface">{vendor.name}</span>
        <span className="font-body text-body-sm text-on-surface-variant">
          {vendor.location ? `${vendor.location} · ` : ""}
          {vendor.product_count} product{vendor.product_count === 1 ? "" : "s"}
        </span>
        {vendor.description && <span className="font-body text-body-sm text-on-surface-variant line-clamp-2">{vendor.description}</span>}
      </span>
    </Link>
  );
}
