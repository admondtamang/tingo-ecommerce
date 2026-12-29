import { countryName } from "./countries";
import type { BillingAddress, Cents, Currency, FullAddress } from "./types";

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

/** How an order travels: "UPS Ground" or "cash on delivery". */
export function shippingMethodLabel(m: "cod" | "ups"): string {
  return m === "ups" ? "UPS Ground" : "cash on delivery"; // same names as cart.MethodName in Go
}
