import Link from "next/link";
import { dispatchText } from "@/lib/format";
import type { VendorProfile } from "@/lib/types";

/** Gallery footer, on the home and product pages. */
export function GalleryFooter({ vendor }: { vendor: VendorProfile }) {
  const link = "underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-on-primary";
  return (
    <footer className="bg-primary text-on-primary">
      <div className="mx-auto max-w-[1440px] px-4 md:px-8 py-14 md:py-20 flex flex-col gap-10 md:flex-row md:items-end md:justify-between">
        <p className="font-heading font-extralight text-[44px]/[48px] md:text-[80px]/[84px] tracking-[-0.02em]">{vendor.name}</p>
        <div className="flex flex-wrap gap-x-14 gap-y-6 font-sans text-body-lg">
          <ul className="flex flex-col gap-1.5">
            {vendor.location && <li>{vendor.location}</li>}
            <li>{dispatchText[vendor.dispatch_sla]}</li>
            {vendor.cod_enabled && <li>Cash on Delivery</li>}
          </ul>
          <ul className="flex flex-col gap-1.5">
            <li>
              <Link href="/#shop" className={link}>
                Shop all
              </Link>
            </li>
            <li>
              <Link href="/cart" className={link}>
                Your cart
              </Link>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
