/**
 * Store API client. Pages and components only talk to this module.
 *
 * - Server components call the Go API directly (API_URL).
 * - The browser calls `/api/*`, which next.config.ts rewrites to the Go API,
 *   so there is no CORS and the backend URL is never exposed.
 *
 * The server is the single source of truth for the cart: every cart call
 * returns the full recalculated Cart. Guest carts are identified by an opaque
 * `Cart-Token` that the server issues and we keep in localStorage.
 */
import type {
  AdminMe,
  AdminOrderDetail,
  AdminOrderList,
  AdminProduct,
  ApiError,
  Cart,
  CartCustomer,
  Category,
  CheckoutRequest,
  DevLoginUser,
  Order,
  ProductDetail,
  ProductSummary,
  VendorOrderStatus,
} from "./types";

const SERVER_BASE = process.env.API_URL ?? "http://localhost:8080";
const BROWSER_BASE = "/api";
const TOKEN_KEY = "tingo.cartToken";
const ORDER_KEYS = "tingo.orderKeys";

export class ApiRequestError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
    /** Present when the error concerns the cart; the UI resyncs from it. */
    public cart?: Cart,
  ) {
    super(message);
  }
}

async function parseError(res: Response): Promise<ApiRequestError> {
  try {
    const body = (await res.json()) as ApiError;
    return new ApiRequestError(res.status, body.code, body.message, body.fields, body.cart);
  } catch {
    return new ApiRequestError(res.status, "http_error", `Request failed (${res.status}).`);
  }
}

// ── Catalog (server components; always fresh, rendered inside <Suspense>) ──

async function serverGet<T>(path: string): Promise<T | null> {
  const res = await fetch(`${SERVER_BASE}${path}`, { headers: { Accept: "application/json" } });
  if (res.status === 404) return null;
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as T;
}

export async function listProducts(): Promise<ProductSummary[]> {
  return (await serverGet<ProductSummary[]>("/store/products")) ?? [];
}

export async function getProduct(slug: string): Promise<ProductDetail | null> {
  return serverGet<ProductDetail>(`/store/products/${encodeURIComponent(slug)}`);
}

export async function listCategories(): Promise<Category[]> {
  return (await serverGet<Category[]>("/store/categories")) ?? [];
}

// ── Cart & checkout (browser) ───────────────────────────────────────

function getToken(): string | null {
  return typeof window === "undefined" ? null : localStorage.getItem(TOKEN_KEY);
}

async function browserFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (init.body) headers.set("Content-Type", "application/json");
  const token = getToken();
  if (token) headers.set("Cart-Token", token);

  const res = await fetch(`${BROWSER_BASE}${path}`, { ...init, headers, cache: "no-store" });
  const issued = res.headers.get("Cart-Token");
  if (issued) localStorage.setItem(TOKEN_KEY, issued);
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

const send = <T>(method: string, path: string, body?: unknown) =>
  browserFetch<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

export const cartApi = {
  async get(): Promise<Cart> {
    const cart = await browserFetch<Cart>("/store/cart");
    // The server answers an unknown/finished cart with an empty one (version 0).
    if (cart.version === 0) localStorage.removeItem(TOKEN_KEY);
    return cart;
  },
  addItem: (variantId: string, quantity: number) => send<Cart>("POST", "/store/cart/items", { variant_id: variantId, quantity }),
  updateItem: (itemId: string, quantity: number) => send<Cart>("PATCH", `/store/cart/items/${itemId}`, { quantity }),
  removeItem: (itemId: string) => send<Cart>("DELETE", `/store/cart/items/${itemId}`),
  applyCoupon: (code: string) => send<Cart>("POST", "/store/cart/coupon", { code }),
  removeCoupon: () => send<Cart>("DELETE", "/store/cart/coupon"),
  updateCustomer: (customer: CartCustomer) => send<Cart>("PATCH", "/store/cart/customer", customer),
};

function orderKeys(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(ORDER_KEYS) ?? "{}");
  } catch {
    return {};
  }
}

export const checkoutApi = {
  async placeOrder(req: CheckoutRequest): Promise<Order> {
    const order = await send<Order>("POST", "/store/checkout", req);
    // The cart is consumed by checkout; keep the one-time key to view the order.
    localStorage.removeItem(TOKEN_KEY);
    if (order.access_key) localStorage.setItem(ORDER_KEYS, JSON.stringify({ ...orderKeys(), [order.number]: order.access_key }));
    return order;
  },
  getOrder(number: string): Promise<Order> {
    const key = orderKeys()[number] ?? "";
    return browserFetch<Order>(`/store/orders/${encodeURIComponent(number)}?key=${encodeURIComponent(key)}`);
  },
};

/** Normalised message for any API failure. */
// ── Admin (browser; the session is an HttpOnly cookie on this origin) ──

const orgPath = (org: string) => `/admin/orgs/${encodeURIComponent(org)}`;

function query(params: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : "";
}

export const adminApi = {
  devUsers: () => browserFetch<DevLoginUser[]>("/admin/dev-login"),
  signIn: (email: string) => send<AdminMe>("POST", "/admin/dev-login", { email }),
  signOut: () => send<void>("POST", "/admin/logout"),
  me: () => browserFetch<AdminMe>("/admin/me"),
  orders: (org: string, opts: { status?: VendorOrderStatus; q?: string } = {}) =>
    browserFetch<AdminOrderList>(`${orgPath(org)}/orders${query(opts)}`),
  order: (org: string, id: string) =>
    browserFetch<AdminOrderDetail>(`${orgPath(org)}/orders/${encodeURIComponent(id)}`),
  setOrderStatus: (org: string, id: string, status: VendorOrderStatus) =>
    send<AdminOrderDetail>("PATCH", `${orgPath(org)}/orders/${encodeURIComponent(id)}`, { status }),
  products: (org: string, opts: { q?: string } = {}) =>
    browserFetch<AdminProduct[]>(`${orgPath(org)}/products${query(opts)}`),
};

export function errorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) return err.message;
  if (err instanceof TypeError) return "Can't reach the store right now. Check your connection and try again.";
  if (err instanceof Error) return err.message;
  return "Something went wrong. Please try again.";
}
