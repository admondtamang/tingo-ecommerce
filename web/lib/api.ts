/**
 * Store API client. Pages and components only talk to this module.
 *
 * Today it is backed by the in-browser mock (lib/mock). In step 3 the
 * function bodies are switched to fetch() against the Go API; the
 * signatures and return types (lib/types.ts) stay the same.
 */
import type { Cart, CartCustomer, Category, CheckoutRequest, Order, ProductDetail, ProductSummary } from "./types";
import { categories, products } from "./mock/data";
import { MockApiError, mockStore } from "./mock/store";

// ── Catalog (read on the server) ────────────────────────────────────

export async function listProducts(): Promise<ProductSummary[]> {
  return products;
}

export async function getProduct(slug: string): Promise<ProductDetail | null> {
  return products.find((p) => p.slug === slug) ?? null;
}

export async function listCategories(): Promise<Category[]> {
  return categories;
}

// ── Cart & checkout (called from the browser) ───────────────────────

export const cartApi = {
  get: (): Promise<Cart> => mockStore.getCart(),
  addItem: (variantId: string, quantity: number) => mockStore.addItem(variantId, quantity),
  updateItem: (itemId: string, quantity: number) => mockStore.updateItem(itemId, quantity),
  removeItem: (itemId: string) => mockStore.removeItem(itemId),
  applyCoupon: (code: string) => mockStore.applyCoupon(code),
  removeCoupon: () => mockStore.removeCoupon(),
  updateCustomer: (customer: CartCustomer) => mockStore.updateCustomer(customer),
};

export const checkoutApi = {
  placeOrder: (req: CheckoutRequest): Promise<Order> => mockStore.checkout(req),
  getOrder: (number: string): Promise<Order> => mockStore.getOrder(number),
};

/** Normalised error message for any API failure. */
export function errorMessage(err: unknown): string {
  if (err instanceof MockApiError) return err.message;
  if (err instanceof Error) return err.message;
  return "Something went wrong. Please try again.";
}
