import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Logo } from "./ui";
import { AccountButton } from "./account-button";
import { CartButton } from "./cart-button";

type Variant = "store" | "cart" | "checkout" | "minimal";

/** Store header. Each step of the funnel strips navigation to keep focus. */
export function SiteHeader({ variant = "store" }: { variant?: Variant }) {
  return (
    <header className="sticky top-0 z-20 bg-surface/95 backdrop-blur border-b border-outline-variant">
      <div className="max-w-[1200px] mx-auto px-4 md:px-8 h-14 md:h-16 grid grid-cols-[1fr_auto_1fr] items-center">
        {variant === "checkout" ? (
          <>
            <BackLink href="/cart">Back to cart</BackLink>
            <Logo />
            <span className="justify-self-end font-body text-body-sm text-on-surface-variant">Cash on Delivery</span>
          </>
        ) : (
          <>
            <div className="col-span-2 flex items-center gap-4 md:gap-6">
              <Logo />
              {variant === "store" && (
                <Link href="/vendors" className="font-body text-label-lg font-semibold text-on-surface-variant hover:text-on-surface">
                  Vendors
                </Link>
              )}
            </div>
            <div className="justify-self-end flex items-center gap-1 sm:gap-2">
              {variant === "store" && (
                <>
                  <AccountButton />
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
