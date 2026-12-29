import Link from "next/link";
import { AccountButton } from "./account-button";
import { CartButton } from "./cart-button";
import { ButtonLink } from "./ds/button";
import { ArrowLeft } from "./ds/icons";
import { Logo } from "./ds/logo";

export type HeaderVariant = "store" | "cart" | "checkout" | "minimal";

/** Store header. Each step of the funnel strips navigation to keep focus. */
export function SiteHeader({ variant = "store" }: { variant?: HeaderVariant }) {
  const home = (
    <Link href="/" className="rounded-xs focus-ring">
      <Logo />
    </Link>
  );
  return (
    <header className="sticky top-0 z-20 border-b border-divider bg-surface-page font-sans">
      <div className="mx-auto grid h-14 max-w-[1200px] grid-cols-[1fr_auto_1fr] items-center px-4 md:h-16 md:px-8">
        {variant === "checkout" ? (
          <>
            <BackLink href="/cart">Back to cart</BackLink>
            {home}
            <span className="justify-self-end text-body-1 text-muted">Cash on Delivery</span>
          </>
        ) : (
          <>
            <div className="col-span-2 flex items-center gap-2 md:gap-4">
              {home}
              {variant === "store" && (
                <ButtonLink href="/vendors" variant="tertiary" size="sm">
                  Vendors
                </ButtonLink>
              )}
            </div>
            <div className="flex items-center gap-1 justify-self-end sm:gap-2">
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

function BackLink({ href, children }: { href: string; children: string }) {
  return (
    <ButtonLink href={href} variant="tertiary" size="sm" icon={ArrowLeft} className="justify-self-start">
      <span className="max-sm:sr-only">{children}</span>
    </ButtonLink>
  );
}
