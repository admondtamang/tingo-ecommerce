import Image from "next/image";
import Link from "next/link";
import { dispatchText, initials, isRemote } from "@/lib/format";
import type { VendorProfile, VendorSummary } from "@/lib/types";
import { Card } from "./ds/card";
import { Location, Truck, Wallet, type Icon } from "./ds/icons";

/** The vendor's logo, or its initials when it has none. */
function VendorLogo({ vendor, size }: { vendor: Pick<VendorSummary, "name" | "logo_url">; size: "md" | "lg" }) {
  const box = { md: "size-14 text-h5", lg: "size-20 text-h4 md:size-24" }[size];
  if (vendor.logo_url) {
    return (
      <span className={`${box} relative block shrink-0 overflow-hidden rounded-xl border border-divider bg-surface-raised`}>
        <Image src={vendor.logo_url} unoptimized={isRemote(vendor.logo_url)} alt="" fill sizes="96px" className="object-contain" />
      </span>
    );
  }
  return (
    <span aria-hidden="true" className={`${box} grid shrink-0 place-items-center rounded-xl bg-primary-deep font-heading text-on-primary-deep`}>
      {initials(vendor.name)}
    </span>
  );
}

/** Banner, logo, name and facts at the top of a vendor page. */
export function VendorHero({ vendor }: { vendor: VendorProfile }) {
  return (
    <Card as="section" flush className="overflow-hidden font-sans text-body-1 text-body">
      <div className="relative h-36 bg-primary-subtle md:h-56">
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
      <div className="flex flex-col gap-3 px-4 pb-6 md:px-6">
        <span className="relative -mt-10 inline-flex self-start rounded-2xl bg-surface-raised p-1 md:-mt-12">
          <VendorLogo vendor={vendor} size="lg" />
        </span>
        <h1 className="font-heading text-h3 text-heading">{vendor.name}</h1>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-muted">
          {vendor.location && <Fact icon={Location}>{vendor.location}</Fact>}
          <Fact icon={Truck}>{dispatchText[vendor.dispatch_sla]}</Fact>
          {vendor.cod_enabled && <Fact icon={Wallet}>Cash on Delivery</Fact>}
        </ul>
        {vendor.description && <p className="max-w-3xl">{vendor.description}</p>}
      </div>
    </Card>
  );
}

function Fact({ icon: I, children }: { icon: Icon; children: string }) {
  return (
    <li className="inline-flex items-center gap-1.5">
      <I className="size-4" aria-hidden="true" />
      {children}
    </li>
  );
}

/** One vendor in the directory. */
export function VendorCard({ vendor }: { vendor: VendorSummary }) {
  return (
    <Link
      href={`/vendors/${vendor.slug}`}
      className="flex h-full gap-4 rounded-2xl border border-divider bg-surface-raised p-4 font-sans text-body-1 text-muted transition-colors duration-150 hover:border-control-hover focus-ring"
    >
      <VendorLogo vendor={vendor} size="md" />
      <span className="flex min-w-0 flex-col gap-1">
        <span className="font-semibold text-heading">{vendor.name}</span>
        <span>
          {vendor.location ? `${vendor.location} · ` : ""}
          {vendor.product_count} product{vendor.product_count === 1 ? "" : "s"}
        </span>
        {vendor.description && <span className="line-clamp-2">{vendor.description}</span>}
      </span>
    </Link>
  );
}
