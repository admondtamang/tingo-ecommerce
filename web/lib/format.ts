import { countryName } from "./countries";
import type { BillingAddress, Carrier, Cart, Cents, Currency, DeliveryArea, FullAddress, ShippingMethod, VendorOrderStatus, VendorProfile } from "./types";

const formats: Record<Currency, Intl.NumberFormat> = {
  USD: new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }),
  // "Rs 1,200", and "Rs 1,200.50" only when there are paisa.
  NPR: new Intl.NumberFormat("en-US", { style: "currency", currency: "NPR", currencyDisplay: "narrowSymbol", trailingZeroDisplay: "stripIfInteger" }),
};

export function money(cents: Cents, currency: Currency): string {
  return formats[currency].format(cents / 100);
}

/** Remote (https) images skip the Next.js optimizer: it only serves allow-listed hosts. */
export function isRemote(src: string): boolean {
  return /^https?:\/\//.test(src);
}

/** An address as display lines: street, locality, "City, ST 12345", country. Empty parts are left out. */
export function addressLines(a: FullAddress): string[] {
  const region = [a.state_code || a.state, a.postal_code].filter(Boolean).join(" ");
  return [
    [a.line1, a.line2].filter(Boolean).join(", "),
    a.dependent_locality,
    [a.city, region].filter(Boolean).join(", "),
    a.country_code ? countryName(a.country_code) : "",
  ].filter(Boolean);
}

/** True when the billing details repeat the shipping name and address (checkout's default). */
export function sameBilling(shippingName: string, shipping: FullAddress, billing: BillingAddress): boolean {
  return billing.name === shippingName && addressLines(billing).join("|") === addressLines(shipping).join("|");
}

const areaNames: Record<DeliveryArea, string> = { inside_valley: "inside Kathmandu Valley", outside_valley: "outside Kathmandu Valley" };

/** How an order travels: "UPS Ground", "cash on delivery" or "cash on delivery, inside Kathmandu Valley". */
export function shippingMethodLabel(m: ShippingMethod, area: DeliveryArea | null): string {
  if (m === "ups") return "UPS Ground"; // same names as cart.MethodName in Go
  return area ? `cash on delivery, ${areaNames[area]}` : "cash on delivery";
}

export const carrierName: Record<Carrier, string> = { ups: "UPS" };

/** A package's status in the shopper's words. */
export const statusText: Record<VendorOrderStatus, string> = {
  pending: "Preparing",
  out_for_delivery: "Out for delivery",
  collected: "Delivered",
  cancelled: "Cancelled",
};

/** One label for an order whose packages may be in different states. */
export function orderStatus(statuses: VendorOrderStatus[]): string {
  if (statuses.length === 1) return statusText[statuses[0]];
  const open = statuses.filter((s) => s !== "cancelled" && s !== "collected");
  if (open.length === 0) return statuses.includes("collected") ? "Delivered" : "Cancelled";
  return statuses.includes("out_for_delivery") ? "Partly out for delivery" : "Preparing";
}

/** True while the shopper still has to pick a delivery area: the totals have no delivery fee yet. */
export function needsDeliveryArea(cart: Cart): boolean {
  return !cart.shipping.area && cart.shipping.options.some((o) => o.area && o.available);
}

/** How fast a vendor ships, in the shopper's words. */
export const dispatchText: Record<VendorProfile["dispatch_sla"], string> = { "24h": "Ships within 24 hours", "48h": "Ships within 48 hours", "3-5d": "Ships in 3–5 days" };

/** Up to two letters that stand in for a missing logo or photo. */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter((w) => /^[\p{L}\p{N}]/u.test(w))
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");
}
