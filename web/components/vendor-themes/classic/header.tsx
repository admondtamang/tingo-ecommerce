import Link from "next/link";
import { ArrowLeft } from "@/components/ds/icons";
import type { VendorProfile } from "@/lib/types";
import type { VendorHeaderVariant } from "../header";
import { CartButton } from "../shared/cart-button";
import { VendorLogo } from "../shared/vendor-logo";

/** Classic header: the vendor's logo and name. */
export function ClassicHeader({ variant = "store", vendor }: { variant?: VendorHeaderVariant; vendor: VendorProfile }) {
  const home = (
    <Link href="/" className="inline-flex items-center gap-2 rounded text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
      <VendorLogo vendor={vendor} size="sm" />
      <span className="max-w-[45vw] truncate font-heading text-title-lg font-semibold tracking-tight">{vendor.name}</span>
    </Link>
  );
  return (
    <header className="sticky top-0 z-20 bg-surface-page/95 backdrop-blur border-b border-control">
      <div className="max-w-[1200px] mx-auto px-4 md:px-8 h-14 md:h-16 grid grid-cols-[1fr_auto_1fr] items-center">
        {variant === "checkout" ? (
          <>
            <BackLink href="/cart">Back to cart</BackLink>
            {home}
            {/* No room for both on a phone. */}
            <span className="hidden sm:inline justify-self-end font-sans text-body-sm text-muted">Cash on Delivery</span>
          </>
        ) : (
          <>
            <div className="col-span-2 flex items-center gap-4 md:gap-6">{home}</div>
            <div className="justify-self-end flex items-center gap-1 sm:gap-2">
              {variant === "store" && <CartButton />}
              {variant === "cart" && <BackLink href="/">Continue shopping</BackLink>}
            </div>
          </>
        )}
      </div>
    </header>
  );
}

function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1.5 font-sans text-label-lg font-semibold text-muted hover:text-heading">
      <ArrowLeft className="size-4" aria-hidden="true" />
      <span className="hidden sm:inline">{children}</span>
    </Link>
  );
}
