import type { Cents } from "./types";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function money(cents: Cents): string {
  return usd.format(cents / 100);
}

/** Remote (https) images skip the Next.js optimizer: it only serves allow-listed hosts. */
export function isRemote(src: string): boolean {
  return /^https?:\/\//.test(src);
}
