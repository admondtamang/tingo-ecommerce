import type { Viewport } from "next";
import { DM_Mono, DM_Sans, Figtree, Hepta_Slab, Instrument_Sans } from "next/font/google";
import { AccountProvider } from "@/components/account-provider";
import { CartProvider } from "@/components/cart-provider";
import "./vendor.css";

// Classic
const dmSans = DM_Sans({ variable: "--font-dm-sans", subsets: ["latin"], weight: ["500", "600", "700"] });
const instrumentSans = Instrument_Sans({ variable: "--font-instrument-sans", subsets: ["latin"], weight: ["400", "500", "600"] });
const dmMono = DM_Mono({ variable: "--font-dm-mono", subsets: ["latin"], weight: ["400", "500"] });
// Gallery. Not preloaded: Classic shops do not use them.
const heptaSlab = Hepta_Slab({ variable: "--font-hepta-slab", preload: false });
const figtree = Figtree({ variable: "--font-figtree", preload: false });
const fonts = [dmSans, instrumentSans, dmMono, heptaSlab, figtree].map((f) => f.variable).join(" ");

// eslint-disable-next-line no-restricted-syntax -- the browser's own bar takes no CSS variable
export const viewport: Viewport = { themeColor: "#FAF8FF" };

/**
 * Root layout of vendor shops: nothing of TINGO's look (tingo.css, its themes) reaches these pages.
 * It sits above [vendor]: below it, Next would want every vendor listed at build time.
 */
export default function VendorRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${fonts} h-full antialiased`}>
      <body className="min-h-full flex flex-col font-sans">
        <AccountProvider>
          <CartProvider>{children}</CartProvider>
        </AccountProvider>
      </body>
    </html>
  );
}
