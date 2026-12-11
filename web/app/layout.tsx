import type { Metadata, Viewport } from "next";
import { DM_Mono, DM_Sans, Instrument_Sans } from "next/font/google";
import { AccountProvider } from "@/components/account-provider";
import { CartProvider } from "@/components/cart-provider";
import "./globals.css";

const dmSans = DM_Sans({ variable: "--font-dm-sans", subsets: ["latin"], weight: ["500", "600", "700"] });
const instrumentSans = Instrument_Sans({ variable: "--font-instrument-sans", subsets: ["latin"], weight: ["400", "500", "600"] });
const dmMono = DM_Mono({ variable: "--font-dm-mono", subsets: ["latin"], weight: ["400", "500"] });

export const metadata: Metadata = {
  title: { default: "TINGO — Everyday apparel", template: "%s · TINGO" },
  description: "Everyday clothing with free shipping and Cash on Delivery.",
};

export const viewport: Viewport = { themeColor: "#FAF8FF" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${dmSans.variable} ${instrumentSans.variable} ${dmMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col font-body">
        <AccountProvider>
          <CartProvider>{children}</CartProvider>
        </AccountProvider>
      </body>
    </html>
  );
}
