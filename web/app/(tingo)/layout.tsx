import type { Metadata, Viewport } from "next";
import { Figtree, Inter, Lora } from "next/font/google";
import { AccountProvider } from "@/components/account-provider";
import { CartProvider } from "@/components/cart-provider";
import { themeScript } from "@/components/ds/theme";
import "./tingo.css";

const figtree = Figtree({ variable: "--font-figtree", subsets: ["latin"] });
const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
// Vineyard's headings. Not preloaded: most people never see them.
const lora = Lora({ variable: "--font-lora", preload: false });
const fonts = [figtree, inter, lora].map((f) => f.variable).join(" ");

export const metadata: Metadata = {
  title: { default: "TINGO — Everyday apparel", template: "%s · TINGO" },
  description: "Everyday clothing with Cash on Delivery.",
};

// The browser's own bar takes no CSS variable, and follows the device, not ThemeToggle.
export const viewport: Viewport = {
  themeColor: [
    // eslint-disable-next-line no-restricted-syntax -- see above
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    // eslint-disable-next-line no-restricted-syntax -- see above
    { media: "(prefers-color-scheme: dark)", color: "#181c20" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: the script sets data-theme before React starts.
    <html lang="en" suppressHydrationWarning className={`${fonts} h-full antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="flex min-h-full flex-col font-sans text-body-1">
        <AccountProvider>
          <CartProvider>{children}</CartProvider>
        </AccountProvider>
      </body>
    </html>
  );
}
