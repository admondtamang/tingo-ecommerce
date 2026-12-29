import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { VendorSummary } from "@/lib/types";
import { Logo } from "./ui";
import { AccountButton } from "./account-button";
import { CartButton } from "./cart-button";
import { VendorLogo } from "./vendor-page";

export type HeaderVariant = "store" | "cart" | "checkout" | "minimal";
type Vendor = Pick<VendorSummary, "name" | "logo_url">;

/**
 * Store header. Each step of the funnel strips navigation to keep focus.
 * With `vendor` (that vendor's own site) it carries their name instead of TINGO's,
 * without the vendor directory and accounts, which exist only on TINGO.
 */
export function SiteHeader({ variant = "store", vendor }: { variant?: HeaderVariant; vendor?: Vendor }) {
  const home = vendor ? <VendorHome vendor={vendor} /> : <Logo />;
  return (
    <header className="sticky top-0 z-20 bg-surface/95 backdrop-blur border-b border-outline-variant">
      <div className="max-w-[1200px] mx-auto px-4 md:px-8 h-14 md:h-16 grid grid-cols-[1fr_auto_1fr] items-center">
        {variant === "checkout" ? (
          <>
            <BackLink href="/cart">Back to cart</BackLink>
            {home}
            {/* Vendor names are longer than TINGO: no room for both on a phone. */}
            <span className={`${vendor ? "hidden sm:inline " : ""}justify-self-end font-body text-body-sm text-on-surface-variant`}>Cash on Delivery</span>
          </>
        ) : (
          <>
            <div className="col-span-2 flex items-center gap-4 md:gap-6">
              {home}
              {variant === "store" && !vendor && (
                <Link href="/vendors" className="font-body text-label-lg font-semibold text-on-surface-variant hover:text-on-surface">
                  Vendors
                </Link>
              )}
            </div>
            <div className="justify-self-end flex items-center gap-1 sm:gap-2">
              {variant === "store" && (
                <>
                  {!vendor && <AccountButton />}
                  <CartButton />
                </>
              )}
              {variant === "cart" && <BackLink href="/">Continue shopping</BackLink>}
            </div>
          </>
        )}
      </div>
    </header>
  );
}

function VendorHome({ vendor }: { vendor: Vendor }) {
  return (
    <Link href="/" className="inline-flex items-center gap-2 rounded text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
      <VendorLogo vendor={vendor} size="sm" />
      <span className="max-w-[45vw] truncate font-headline text-title-lg font-semibold tracking-tight">{vendor.name}</span>
    </Link>
  );
}

function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-1.5 font-body text-label-lg font-semibold text-on-surface-variant hover:text-on-surface"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      <span className="hidden sm:inline">{children}</span>
    </Link>
  );
}
