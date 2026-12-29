/**
 * Store API client. Pages and components only talk to this module.
 *
 * - Server components call the Go API directly (API_URL).
 * - The browser calls `/api/*`, which next.config.ts rewrites to the Go API,
 *   so there is no CORS and the backend URL is never exposed.
 *
 * The server is the single source of truth for the cart: every cart call
 * returns the full recalculated Cart. Guest carts are identified by an opaque
 * `Cart-Token` that the server issues and we keep in localStorage. Signed-in
 * shoppers (HttpOnly session cookie) use their account cart instead: at
 * sign-in the server merges the guest cart into it, so we drop the token.
 */
import type {
  AdminVendorShippingInput,
  AdminProductImage,
  StandardPackage,
  AddressSuggestions,
  SavedAddress,
  SavedAddressInput,
  AdminApiClient,
  AdminApiClientInput,
  AdminAuditParams,
  AdminAuditRow,
  AdminCouponParams,
  AdminOrderParams,
  AdminPlatformOrderParams,
  AdminPlatformProductParams,
  AdminProductParams,
  AdminUserParams,
  AdminVendorParams,
  ListParams,
  ListResponse,
  Account,
  AccountOrder,
  AdminCategory,
  AdminCategoryInput,
  AdminCoupon,
  AdminCouponInput,
  AdminMe,
  AdminMember,
  AdminOrderDetail,
  AdminOrderList,
  AdminOrganization,
  AdminProduct,
  AdminProductForm,
  AdminProductInput,
  AdminUserDetail,
  AdminUserList,
  AdminVendor,
  AdminVendorDetail,
  AdminVendorInput,
  AdminVendorProfileInput,
  ApiError,
  Cart,
  CartCustomer,
  ShippingMethod,
  Carrier,
  CarrierSettings,
  CarrierSettingsInput,
  Category,
  CheckoutRequest,
  Currency,
  DeliveryArea,
  DevLoginUser,
  MemberRole,
  Order,
  ProductDetail,
  ProductSummary,
  VendorOrderStatus,
  VendorProfile,
  VendorSummary,
} from "./types";

type QueryValue = string | number | boolean | null | undefined;

/** Query string from params; empty, null and undefined values are left out. */
export function query(params: object): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params as Record<string, QueryValue>)) if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : "";
}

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

type Paging = { page?: number; per_page?: number };
export type ProductParams = Paging & { vendor?: string; category?: string; sort?: string };

async function serverList<T>(path: string): Promise<ListResponse<T>> {
  return (await serverGet<ListResponse<T>>(path)) ?? { items: [], total: 0, page: 1, per_page: 1, sort: "" };
}

/** One page of the active products; with vendor, only that vendor's (vendor page). */
export const listProducts = (params: ProductParams) => serverList<ProductSummary>(`/store/products${query(params)}`);

export const listVendors = (params: Paging) => serverList<VendorSummary>(`/store/vendors${query(params)}`);

/** The next pages of the same lists, asked for by the browser. */
export const moreProducts = (params: ProductParams) => browserFetch<ListResponse<ProductSummary>>(`/store/products${query(params)}`);
export const moreVendors = (params: Paging) => browserFetch<ListResponse<VendorSummary>>(`/store/vendors${query(params)}`);

export async function getVendor(slug: string): Promise<VendorProfile | null> {
  return serverGet<VendorProfile>(`/store/vendors/${encodeURIComponent(slug)}`);
}

export async function getProduct(slug: string): Promise<ProductDetail | null> {
  return serverGet<ProductDetail>(`/store/products/${encodeURIComponent(slug)}`);
}

/** With vendor, only the categories it sells in. */
export async function listCategories(vendor?: string): Promise<Category[]> {
  return (await serverGet<Category[]>(`/store/categories${query({ vendor })}`)) ?? [];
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
  /** Refuses an item in another currency than the cart (409 currency_mismatch), unless replaceCart empties the cart first. */
  addItem: (variantId: string, quantity: number, replaceCart?: boolean) =>
    send<Cart>("POST", "/store/cart/items", { variant_id: variantId, quantity, replace_cart: replaceCart }),
  updateItem: (itemId: string, quantity: number) => send<Cart>("PATCH", `/store/cart/items/${itemId}`, { quantity }),
  removeItem: (itemId: string) => send<Cart>("DELETE", `/store/cart/items/${itemId}`),
  applyCoupon: (code: string) => send<Cart>("POST", "/store/cart/coupon", { code }),
  removeCoupon: () => send<Cart>("DELETE", "/store/cart/coupon"),
  updateCustomer: (customer: CartCustomer) => send<Cart>("PATCH", "/store/cart/customer", customer),
  setShipping: (method: ShippingMethod, area?: DeliveryArea) => send<Cart>("PUT", "/store/cart/shipping", { method, area }),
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

// ── Accounts (browser; the session is an HttpOnly cookie on this origin) ──

export const authApi = {
  async register(email: string, password: string, name: string): Promise<Account> {
    const me = await send<Account>("POST", "/auth/register", { email, password, name });
    localStorage.removeItem(TOKEN_KEY); // the guest cart now lives in the account
    return me;
  },
  async login(email: string, password: string): Promise<Account> {
    const me = await send<Account>("POST", "/auth/login", { email, password });
    localStorage.removeItem(TOKEN_KEY);
    return me;
  },
  async logout(): Promise<void> {
    await send<void>("POST", "/auth/logout");
    localStorage.removeItem(TOKEN_KEY);
  },
  /** The signed-in account, or null when signed out. */
  async me(): Promise<Account | null> {
    try {
      return await browserFetch<Account>("/auth/me");
    } catch (err) {
      if (err instanceof ApiRequestError && err.status === 401) return null;
      throw err;
    }
  },
  updateName: (name: string) => send<Account>("PATCH", "/auth/me", { name }),
  changePassword: (current_password: string, new_password: string) =>
    send<void>("POST", "/auth/password", { current_password, new_password }),
  forgotPassword: (email: string) => send<void>("POST", "/auth/password/forgot", { email }),
  async resetPassword(token: string, password: string): Promise<Account> {
    const me = await send<Account>("POST", "/auth/password/reset", { token, password });
    localStorage.removeItem(TOKEN_KEY);
    return me;
  },
  orders: (params: Paging) => browserFetch<ListResponse<AccountOrder>>(`/store/account/orders${query(params)}`),
};

/** Customer address book (signed in). */
export const addressApi = {
  list: () => browserFetch<{ items: SavedAddress[] }>("/store/account/addresses"),
  create: (a: SavedAddressInput) => send<SavedAddress>("POST", "/store/account/addresses", a),
  update: (id: string, a: SavedAddressInput) => send<SavedAddress>("PUT", `/store/account/addresses/${id}`, a),
  remove: (id: string) => send<void>("DELETE", `/store/account/addresses/${id}`),
  makeDefault: (id: string) => send<{ items: SavedAddress[] }>("POST", `/store/account/addresses/${id}/default`),
};

/** Address autocomplete, proxied by the API (Photon / OpenStreetMap). */
export function searchAddresses(q: string, country: string, signal?: AbortSignal): Promise<AddressSuggestions> {
  const p = new URLSearchParams({ q });
  if (country) p.set("country", country);
  return browserFetch<AddressSuggestions>(`/store/geo/autocomplete?${p}`, { signal });
}

// ── Admin (browser; the session is an HttpOnly cookie on this origin) ──

/** Vendor screens: every call is scoped to one vendor. */
const vendorPath = (vendor: string) => `/admin/vendors/${encodeURIComponent(vendor)}`;

const productPath = (vendor: string, id: string) => `${vendorPath(vendor)}/products/${encodeURIComponent(id)}`;
const memberPath = (vendor: string, user: string) => `${vendorPath(vendor)}/members/${encodeURIComponent(user)}`;
const platform = "/admin/platform";

export const adminApi = {
  /** Dev-only password-less picker; 404 (dev_login_disabled) outside local testing. */
  devUsers: () => browserFetch<DevLoginUser[]>("/admin/dev-login"),
  devSignIn: (email: string) => send<AdminMe>("POST", "/admin/dev-login", { email }),
  signOut: () => authApi.logout(),
  me: () => browserFetch<AdminMe>("/admin/me"),
  orders: (vendor: string, params: AdminOrderParams = {}) => browserFetch<AdminOrderList>(`${vendorPath(vendor)}/orders${query(params)}`),
  order: (vendor: string, id: string) =>
    browserFetch<AdminOrderDetail>(`${vendorPath(vendor)}/orders/${encodeURIComponent(id)}`),
  setOrderStatus: (vendor: string, id: string, status: VendorOrderStatus) =>
    send<AdminOrderDetail>("PATCH", `${vendorPath(vendor)}/orders/${encodeURIComponent(id)}`, { status }),
  /** An empty number removes it. */
  setTracking: (vendor: string, id: string, t: { carrier: Carrier; tracking_number: string }) =>
    send<AdminOrderDetail>("PUT", `${vendorPath(vendor)}/orders/${encodeURIComponent(id)}/tracking`, t),
  addOrderNote: (vendor: string, id: string, text: string) =>
    send<AdminOrderDetail>("POST", `${vendorPath(vendor)}/orders/${encodeURIComponent(id)}/notes`, { text }),
  /** Only for an email that was not sent; 409 email_not_failed otherwise. */
  retryOrderEmail: (vendor: string, id: string, email: number) =>
    send<AdminOrderDetail>("POST", `${vendorPath(vendor)}/orders/${encodeURIComponent(id)}/emails/${email}/retry`),
  vendor: (vendor: string) => browserFetch<AdminVendorDetail>(vendorPath(vendor)),
  updateProfile: (vendor: string, p: AdminVendorProfileInput) => send<AdminVendorDetail>("PUT", `${vendorPath(vendor)}/profile`, p),
  updateShipping: (vendor: string, s: AdminVendorShippingInput) =>
    send<AdminVendorDetail>("PUT", `${vendorPath(vendor)}/shipping`, s),
  /** Owners only. Hides the active products until they are repriced; hidden_products says how many. */
  updateCurrency: (vendor: string, currency: Currency) =>
    send<AdminVendorDetail & { hidden_products: number }>("PUT", `${vendorPath(vendor)}/currency`, { currency }),
  products: (vendor: string, params: AdminProductParams = {}) =>
    browserFetch<ListResponse<AdminProduct>>(`${vendorPath(vendor)}/products${query(params)}`),
  product: (vendor: string, id: string) => browserFetch<AdminProductForm>(productPath(vendor, id)),
  createProduct: (vendor: string, p: AdminProductInput) => send<AdminProductForm>("POST", `${vendorPath(vendor)}/products`, p),
  updateProduct: (vendor: string, id: string, p: AdminProductInput) => send<AdminProductForm>("PUT", productPath(vendor, id), p),
  archiveProduct: (vendor: string, id: string) => send<void>("DELETE", productPath(vendor, id)),

  async uploadImages(vendor: string, productId: string, files: File[]): Promise<{ images: AdminProductImage[]; image_url: string }> {
    const form = new FormData();
    for (const f of files) form.append("files", f);
    const token = getToken();
    const headers: HeadersInit = { Accept: "application/json" };
    if (token) (headers as Record<string, string>)["Cart-Token"] = token;
    const res = await fetch(`${BROWSER_BASE}${productPath(vendor, productId)}/images`, {
      method: "POST",
      body: form,
      headers,
      cache: "no-store",
    });
    if (!res.ok) throw await parseError(res);
    return (await res.json()) as { images: AdminProductImage[]; image_url: string };
  },
  deleteImage: (vendor: string, productId: string, imageId: string) =>
    send<{ images: AdminProductImage[]; image_url: string }>("DELETE", `${productPath(vendor, productId)}/images/${encodeURIComponent(imageId)}`),
  reorderImages: (vendor: string, productId: string, imageIds: string[]) =>
    send<{ images: AdminProductImage[]; image_url: string }>("PUT", `${productPath(vendor, productId)}/images/reorder`, { image_ids: imageIds }),

  categories: () => browserFetch<AdminCategory[]>("/admin/categories"),

  members: (vendor: string) => browserFetch<AdminMember[]>(`${vendorPath(vendor)}/members`),
  addMember: (vendor: string, m: { email: string; name: string; role: MemberRole }) =>
    send<AdminMember>("POST", `${vendorPath(vendor)}/members`, m),
  setMemberRole: (vendor: string, user: string, role: MemberRole) => send<AdminMember>("PATCH", memberPath(vendor, user), { role }),
  removeMember: (vendor: string, user: string) => send<void>("DELETE", memberPath(vendor, user)),

  /** Ends the super admin's masquerade (no-op when not acting). */
  exitActing: () => send<AdminMe>("POST", "/admin/act/exit"),

  platform: {
    /** Act as this vendor: owner rights on its screens, every change audited. */
    actAs: (vendor: string) => send<AdminMe>("POST", `${platform}/vendors/${encodeURIComponent(vendor)}/act`),
    /** Every vendor's orders and products. Super admins change them through the vendor routes (audited). */
    orders: (params: AdminPlatformOrderParams = {}) => browserFetch<AdminOrderList>(`${platform}/orders${query(params)}`),
    /** A whole order with every vendor's package. Status and tracking change on the package. */
    order: (number: string) => browserFetch<Order>(`${platform}/orders/${encodeURIComponent(number)}`),
    products: (params: AdminPlatformProductParams = {}) =>
      browserFetch<ListResponse<AdminProduct>>(`${platform}/products${query(params)}`),
    users: (params: AdminUserParams = {}) => browserFetch<AdminUserList>(`${platform}/users${query(params)}`),
    user: (id: string) => browserFetch<AdminUserDetail>(`${platform}/users/${encodeURIComponent(id)}`),
    updateUser: (id: string, u: { name: string; email: string }) =>
      send<AdminUserDetail>("PATCH", `${platform}/users/${encodeURIComponent(id)}`, u),
    /** Emails the user a one-time "set a new password" link. */
    sendPasswordReset: (id: string) => send<void>("POST", `${platform}/users/${encodeURIComponent(id)}/password-reset`),
    audit: (params: AdminAuditParams = {}) => browserFetch<ListResponse<AdminAuditRow>>(`${platform}/audit${query(params)}`),
    standardPackage: () => browserFetch<StandardPackage>(`${platform}/settings/shipping`),
    updateStandardPackage: (p: StandardPackage) => send<StandardPackage>("PUT", `${platform}/settings/shipping`, p),
    carrierSettings: (carrier: Carrier) => browserFetch<CarrierSettings>(`${platform}/settings/carriers/${carrier}`),
    /** The server tries the credentials with the carrier first and saves nothing when it refuses them. */
    updateCarrierSettings: (carrier: Carrier, s: CarrierSettingsInput) =>
      send<CarrierSettings>("PUT", `${platform}/settings/carriers/${carrier}`, s),
    /** Deletes the saved credentials. */
    turnOffCarrier: (carrier: Carrier) => send<CarrierSettings>("DELETE", `${platform}/settings/carriers/${carrier}`),
    orgs: (params: ListParams = {}) => browserFetch<ListResponse<AdminOrganization>>(`${platform}/orgs${query(params)}`),
    createOrg: (name: string) => send<AdminOrganization>("POST", `${platform}/orgs`, { name }),
    vendors: (params: AdminVendorParams = {}) => browserFetch<ListResponse<AdminVendor>>(`${platform}/vendors${query(params)}`),
    createVendor: (v: AdminVendorInput) => send<AdminVendor>("POST", `${platform}/vendors`, v),
    updateVendor: (id: string, v: AdminVendorInput) => send<AdminVendor>("PUT", `${platform}/vendors/${encodeURIComponent(id)}`, v),
    coupons: (params: AdminCouponParams = {}) => browserFetch<ListResponse<AdminCoupon>>(`${platform}/coupons${query(params)}`),
    createCoupon: (c: AdminCouponInput) => send<AdminCoupon>("POST", `${platform}/coupons`, c),
    updateCoupon: (id: string, c: AdminCouponInput) => send<AdminCoupon>("PUT", `${platform}/coupons/${encodeURIComponent(id)}`, c),
    /** Deletes an unused coupon; a used one is deactivated instead (deleted: false). */
    deleteCoupon: (id: string) => send<{ deleted: boolean }>("DELETE", `${platform}/coupons/${encodeURIComponent(id)}`),
    /** Other websites that sell through /v1. Never deleted, orders point at them: turn one off instead. */
    apiClients: (params: ListParams = {}) => browserFetch<ListResponse<AdminApiClient>>(`${platform}/api-clients${query(params)}`),
    createApiClient: (c: AdminApiClientInput) => send<AdminApiClient>("POST", `${platform}/api-clients`, c),
    updateApiClient: (id: string, c: AdminApiClientInput) => send<AdminApiClient>("PUT", `${platform}/api-clients/${encodeURIComponent(id)}`, c),
    categories: () => browserFetch<AdminCategory[]>(`${platform}/categories`),
    createCategory: (c: AdminCategoryInput) => send<AdminCategory>("POST", `${platform}/categories`, c),
    updateCategory: (id: string, c: AdminCategoryInput) => send<AdminCategory>("PUT", `${platform}/categories/${encodeURIComponent(id)}`, c),
    deleteCategory: (id: string) => send<void>("DELETE", `${platform}/categories/${encodeURIComponent(id)}`),
  },
};

/** Normalised message for any API failure. */

export function errorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) return err.message;
  if (err instanceof TypeError) return "Can't reach the store right now. Check your connection and try again.";
  if (err instanceof Error) return err.message;
  return "Something went wrong. Please try again.";
}
