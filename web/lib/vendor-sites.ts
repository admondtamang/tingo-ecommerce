/** Hostnames that serve one vendor's own shop → that vendor's slug. To add one, see docs/DEPLOY.md. */
const VENDOR_SITES = new Map([
  ["yanglashop.vercel.app", "yangla-clothing"],
  ["yangla.localhost", "yangla-clothing"], // local development
]);

/** The vendor whose site this Host header names; undefined on TINGO itself. */
export function vendorForHost(host: string | null): string | undefined {
  return VENDOR_SITES.get((host ?? "").split(":")[0].toLowerCase());
}
