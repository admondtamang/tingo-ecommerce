import { NextResponse, type NextRequest } from "next/server";
import { vendorForHost } from "@/lib/vendor-sites";

/**
 * Vendor sites: on a vendor's own hostname, /x is served by app/(vendor)/site/[vendor]/x.
 * Paths without a page there (/admin, /account, /vendors) are a 404.
 */
export function proxy(request: NextRequest) {
  const url = request.nextUrl.clone();
  const vendor = vendorForHost(request.headers.get("host"));
  if (vendor) {
    url.pathname = `/site/${vendor}${url.pathname === "/" ? "" : url.pathname}`;
    return NextResponse.rewrite(url);
  }
  // On TINGO these pages have no address of their own.
  if (/^\/site(\/|$)/.test(url.pathname)) return new NextResponse("Not found", { status: 404 });
}

// Paths with a dot are files (product photos live under /products/*.webp).
export const config = { matcher: ["/((?!api/|_next/|_vercel/|.*\\..*).*)"] };
