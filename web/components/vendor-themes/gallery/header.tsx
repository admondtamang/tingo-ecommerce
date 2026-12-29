import Image from "next/image";
import Link from "next/link";
import { isRemote } from "@/lib/format";
import type { VendorProfile } from "@/lib/types";
import { CartButton } from "../shared/cart-button";
import type { VendorHeaderVariant } from "../header";

const link = "font-sans text-body-lg text-heading hover:text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-primary";

/** Gallery header: the vendor's own logo (any shape) or name. Cart and checkout keep only the way back. */
export function GalleryHeader({ vendor, variant = "store" }: { vendor: VendorProfile; variant?: VendorHeaderVariant }) {
  return (
    <header className="sticky top-0 z-20 bg-surface-page">
      <div className="mx-auto max-w-[1440px] px-4 md:px-8 h-16 md:h-20 flex items-center justify-between gap-6">
        <Link href="/" className="min-w-0 rounded focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary">
          {vendor.logo_url ? (
            <Image
              src={vendor.logo_url}
              unoptimized={isRemote(vendor.logo_url)}
              alt={vendor.name}
              width={320}
              height={96}
              priority
              className="h-9 md:h-11 w-auto max-w-[45vw] object-contain object-left"
            />
          ) : (
            <span className="block truncate font-heading text-[22px] md:text-[26px] font-light tracking-tight">{vendor.name}</span>
          )}
        </Link>
        <div className="flex items-center gap-5 md:gap-8">
          {variant === "store" && (
            <>
              <Link href="/#shop" className={`${link} hidden sm:inline`}>
                Shop
              </Link>
              <CartButton />
            </>
          )}
          {variant === "cart" && (
            <Link href="/" className={link}>
              Continue shopping
            </Link>
          )}
          {variant === "checkout" && (
            <Link href="/cart" className={link}>
              Back to cart
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
