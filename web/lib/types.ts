/**
 * API contract for the TINGO store API.
 *
 * These types are the agreement between the Next.js app and the Go backend:
 * the backend must return exactly these shapes (snake_case JSON). All money
 * values are integer cents.
 */

export type Cents = number;

export interface VendorRef {
  id: string;
  name: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  parent_slug: string | null;
}

export interface ProductSummary {
  id: string;
  slug: string;
  title: string;
  /** Short one-liner shown on product cards. */
  summary: string;
  color: string;
  image_url: string;
  price: Cents;
  compare_at_price: Cents | null;
  vendor: VendorRef;
  category_slugs: string[];
}

export interface ProductVariant {
  id: string;
  size: string;
  sku: string;
  in_stock: boolean;
  /** Units available; the UI caps quantity pickers at this. */
  stock: number;
}

export interface ProductDetail extends ProductSummary {
  description: string;
  categories: Pick<Category, "name" | "slug">[];
  variants: ProductVariant[];
  cod_eligible: boolean;
}

// ── Cart ────────────────────────────────────────────────────────────
// The server is the single source of truth: every cart endpoint returns
// the complete, freshly calculated Cart. The client never computes totals.

export type CartErrorCode =
  | "insufficient_stock"
  | "unavailable"
  | "cod_unavailable"
  | "coupon_invalid"
  | "coupon_expired"
  | "coupon_min_subtotal"
  | "coupon_exhausted";

export interface CartError {
  code: CartErrorCode;
  message: string;
  item_id?: string;
}

export interface CartItem {
  id: string;
  variant_id: string;
  product_id: string;
  slug: string;
  title: string;
  image_url: string;
  color: string;
  size: string;
  sku: string;
  vendor: VendorRef;
  unit_price: Cents;
  quantity: number;
  line_total: Cents;
  /** Max quantity currently purchasable (stock). */
  max_quantity: number;
}

export interface CartTotals {
  subtotal: Cents;
  discount: Cents;
  shipping: Cents;
  total: Cents;
  currency: "USD";
}

export interface AppliedCoupon {
  code: string;
  description: string;
  discount: Cents;
}

export interface Address {
  line1: string;
  city: string;
  postal_code: string;
}

export interface CartCustomer {
  email?: string;
  phone?: string;
  name?: string;
  address?: Address;
  note?: string;
}

export interface Cart {
  version: number;
  items: CartItem[];
  item_count: number;
  coupon: AppliedCoupon | null;
  totals: CartTotals;
  customer: CartCustomer;
  /** Per-vendor breakdown: one checkout becomes one sub-order per vendor. */
  vendors: { vendor: VendorRef; subtotal: Cents; item_count: number }[];
  errors: CartError[];
}

// ── Orders ──────────────────────────────────────────────────────────

export type VendorOrderStatus = "pending" | "out_for_delivery" | "collected" | "cancelled";

export interface OrderItem {
  title: string;
  image_url: string;
  color: string;
  size: string;
  sku: string;
  quantity: number;
  unit_price: Cents;
  line_total: Cents;
  vendor: VendorRef;
}

export interface Order {
  number: string;
  email: string | null;
  phone: string | null;
  customer_name: string;
  shipping_address: Address;
  note: string;
  payment_method: "cod";
  payment_status: "pending_collection" | "collected";
  coupon_code: string | null;
  totals: CartTotals;
  items: OrderItem[];
  vendor_orders: { vendor: VendorRef; status: VendorOrderStatus; total: Cents }[];
  created_at: string;
  /** Returned only once, from checkout: lets a guest re-open their order. */
  access_key?: string;
}

export interface CheckoutRequest {
  email?: string;
  phone?: string;
  name: string;
  address: Address;
  note?: string;
  payment_method: "cod";
}

export interface ApiError {
  code: string;
  message: string;
  fields?: Record<string, string>;
  /** Present when the error is about the cart (e.g. stock changed at checkout). */
  cart?: Cart;
}

// ── Admin (back office) ─────────────────────────────────────────────

export type AdminRole = "super_admin" | "owner" | "staff";

export interface AdminOrgRef {
  id: string;
  name: string;
  role: AdminRole;
}

export interface AdminMe {
  id: string;
  email: string;
  name: string;
  is_super_admin: boolean;
  orgs: AdminOrgRef[];
}

/** Dev-only sign-in picker entry. */
export interface DevLoginUser {
  id: string;
  email: string;
  name: string;
  is_super_admin: boolean;
  org_names: string;
}

export interface AdminOrderRow {
  id: string;
  status: VendorOrderStatus;
  total_cents: Cents;
  created_at: string;
  updated_at: string;
  number: string;
  customer_name: string;
  email: string | null;
  phone: string | null;
  vendor_id: string;
  vendor_name: string;
  item_count: number;
}

export interface AdminOrderList {
  orders: AdminOrderRow[];
  /** Per status, plus "all". */
  counts: Record<VendorOrderStatus | "all", number>;
}

export interface AdminOrderLine {
  id: string;
  title: string;
  sku: string;
  size: string;
  color: string;
  image_url: string;
  unit_price_cents: Cents;
  quantity: number;
  line_total_cents: Cents;
}

export interface AdminOrderDetail {
  id: string;
  number: string;
  status: VendorOrderStatus;
  next_statuses: VendorOrderStatus[];
  vendor_id: string;
  vendor_name: string;
  customer_name: string;
  email: string | null;
  phone: string | null;
  shipping_address: Address;
  note: string;
  coupon_code: string | null;
  subtotal_cents: Cents;
  discount_cents: Cents;
  total_cents: Cents;
  commission_cents: Cents;
  created_at: string;
  updated_at: string;
  items: AdminOrderLine[];
}

export interface AdminProduct {
  id: string;
  slug: string;
  title: string;
  status: "draft" | "active" | "archived";
  price_cents: Cents;
  image_url: string;
  updated_at: string;
  vendor_id: string;
  vendor_name: string;
  total_stock: number;
  category_names: string[];
}
