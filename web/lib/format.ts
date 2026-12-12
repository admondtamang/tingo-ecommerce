import type { Address, BillingAddress, Cents } from "./types";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function money(cents: Cents): string {
  return usd.format(cents / 100);
}

/** Remote (https) images skip the Next.js optimizer: it only serves allow-listed hosts. */
export function isRemote(src: string): boolean {
  return /^https?:\/\//.test(src);
}

/** True when the billing details repeat the shipping name and address (checkout's default). */
export function sameBilling(shippingName: string, shipping: Address, billing: BillingAddress): boolean {
  return (
    billing.name === shippingName &&
    billing.line1 === shipping.line1 &&
    billing.city === shipping.city &&
    billing.postal_code === shipping.postal_code
  );
}
