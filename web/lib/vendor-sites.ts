/** Vendor shops on hostnames that do not follow the subdomain rule below. */
const OTHER_HOSTS = new Map([
  ["yangla.store", "yangla-clothing"],
  ["yanglashop.vercel.app", "yangla-clothing"],
]);

/** TINGO's own subdomains. */
const TINGO = new Set(["tingo", "www"]);

/**
 * The vendor whose own site this Host header names; undefined on TINGO.
 * <vendor slug>.yangla.store is that vendor's shop (<slug>.localhost in development).
 */
export function vendorForHost(host: string | null): string | undefined {
  const name = (host ?? "").split(":")[0].toLowerCase();
  const sub = /^([a-z0-9-]+)\.(yangla\.store|localhost)$/.exec(name)?.[1];
  return sub && !TINGO.has(sub) ? sub : OTHER_HOSTS.get(name);
}

/** The address of that vendor's own shop. Browser only: on localhost it keeps the port of the page. */
export function vendorSiteUrl(slug: string): string {
  const { hostname, port } = window.location;
  return hostname === "localhost" ? `http://${slug}.localhost:${port}` : `https://${slug}.yangla.store`;
}
