/**
 * API contract for the TINGO store API.
 *
 * These types are the agreement between the Next.js app and the Go backend:
 * the backend must return exactly these shapes (snake_case JSON). All money
 * values are integer minor units (cents, or paisa for NPR) of the currency next to them.
 */

export type Cents = number;

/** What a vendor sells in. Adding one also needs the Go side (plan O, decision 1). */
export type Currency = "USD" | "NPR";

export interface VendorRef {
  id: string;
  name: string;
  /** Vendor page: /vendors/{slug}. */
  slug: string;
}

/** One entry of the vendor directory (/vendors). */
export interface VendorSummary {
  id: string;
  name: string;
  slug: string;
  location: string;
  description: string;
  logo_url: string;
  /** Active products. */
  product_count: number;
}

/** The look of a vendor's own site (plan N). TINGO's pages do not use it. */
export type VendorTheme = "classic" | "gallery";

/** Head of a vendor page; its products come from listProducts({ vendor }). */
export interface VendorProfile extends VendorSummary {
  banner_url: string;
  dispatch_sla: "24h" | "48h" | "3-5d";
  cod_enabled: boolean;
  theme: VendorTheme;
  /** Image paths or links, in order, for themes that show them. */
  photos: string[];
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
  /** The vendor's. */
  currency: Currency;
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
  image_url: string | null;
}

export interface ProductImage {
  id: string;
  url: string;
}

export interface ProductDetail extends ProductSummary {
  description: string;
  categories: Pick<Category, "name" | "slug">[];
  variants: ProductVariant[];
  images: ProductImage[];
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
  | "coupon_exhausted"
  /** The item is priced in another currency than the cart: left out of the totals, blocks checkout. */
  | "currency_mismatch"
  /** Info: the chosen delivery option is no longer available, another one is used. */
  | "shipping_method_changed";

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
  currency: Currency;
  /** Max quantity currently purchasable (stock). */
  max_quantity: number;
}

export interface CartTotals {
  subtotal: Cents;
  discount: Cents;
  shipping: Cents;
  total: Cents;
  currency: Currency;
}

export interface AppliedCoupon {
  code: string;
  description: string;
  discount: Cents;
}

/**
 * Structured postal address (Go: address.Address), used by the address book, the cart, checkout and order snapshots.
 * `provider` is "photon" when picked from autocomplete, else "manual". Orders placed before plan I only have
 * line1, city and postal_code filled.
 */
export interface FullAddress {
  line1: string;
  line2: string;
  /** Ward, tole, neighbourhood. */
  dependent_locality: string;
  city: string;
  state: string;
  /** "CA", "ON"; the server fills it for US/Canada when empty. */
  state_code: string;
  postal_code: string;
  /** ISO 3166-1 alpha-2. */
  country_code: string;
  lat: number | null;
  lng: number | null;
  place_id: string;
  provider: "photon" | "manual";
  formatted: string;
}

/** An entry in the customer's address book (GET /store/account/addresses). */
export interface SavedAddress extends FullAddress {
  id: string;
  label: string;
  name: string;
  phone: string;
  is_default: boolean;
  created_at: string;
}

export type SavedAddressInput = FullAddress & { label: string; name: string; phone: string; is_default?: boolean };

/** GET /store/geo/autocomplete. `enabled` is false when the server has autocomplete turned off. */
export interface AddressSuggestions {
  items: FullAddress[];
  enabled: boolean;
}

/** Who pays, and where. Checkout copies the shipping name and address when they are the same. */
export interface BillingAddress extends FullAddress {
  name: string;
}

export interface CartCustomer {
  email?: string;
  phone?: string;
  name?: string;
  address?: FullAddress;
  /** null: billing is the same as shipping. */
  billing?: BillingAddress | null;
  /** Signed in: save the shipping address to the address book at checkout. */
  save_address?: boolean;
  note?: string;
}

export type ShippingMethod = "cod" | "ups";

/** Where a rupee order goes, when a vendor in it charges a different fee outside Kathmandu Valley (plan P). */
export type DeliveryArea = "inside_valley" | "outside_valley";

/** Why an option can't be chosen right now. */
export type ShippingReason = "cod_unavailable" | "vendor_cod_only" | "no_ship_from" | "address_needed" | "ups_error";

export interface ShippingOption {
  method: ShippingMethod;
  /** Set when the price depends on the area: then "cod" is listed once per area. */
  area?: DeliveryArea;
  available: boolean;
  reason?: ShippingReason;
  /** Sum of the vendors' shares. */
  total: Cents;
  /** "UPS Ground" for UPS. */
  service?: string;
  vendors: { vendor_id: string; cents: Cents }[];
  /** standard_package: the product has no weight or size, so the standard package was used. */
  warnings?: { code: "standard_package"; product_id: string; title: string }[];
}

/** The cart's delivery choice. UPS is missing from options when the store has no UPS credentials. */
export interface CartShipping {
  method: ShippingMethod;
  /** The area picked. null while options have areas: not picked yet, so no fee is in the totals and checkout answers 422 `delivery_area`. */
  area: DeliveryArea | null;
  options: ShippingOption[];
}

export interface Cart {
  version: number;
  items: CartItem[];
  item_count: number;
  coupon: AppliedCoupon | null;
  totals: CartTotals;
  customer: CartCustomer;
  shipping: CartShipping;
  /** Per-vendor breakdown: one checkout becomes one sub-order per vendor. shipping: its share for the chosen method. */
  vendors: { vendor: VendorRef; subtotal: Cents; item_count: number; shipping: Cents }[];
  errors: CartError[];
}

// ── Orders ──────────────────────────────────────────────────────────

export type VendorOrderStatus = "pending" | "out_for_delivery" | "collected" | "cancelled";

/** A delivery company the server can talk to. */
export type Carrier = "ups";

/** A package's tracking number and what the carrier last said about it. It never changes the package's own status. */
export interface Tracking {
  carrier: Carrier;
  number: string;
  /** The package's page on the carrier's site. */
  url: string;
  /** The carrier's words, "" until it has a scan. */
  status: string;
  delivered: boolean;
  /** "Louisville, KY, US" or "". */
  location: string;
  /** Time of the last scan. */
  scanned_at: string | null;
  /** A plain date: "2026-12-31". */
  expected: string | null;
}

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
  shipping_address: FullAddress;
  billing_address: BillingAddress;
  note: string;
  /** Every order is paid in cash; shipping_method is how it travels. */
  payment_method: "cod";
  shipping_method: ShippingMethod;
  /** null: the fee did not depend on the area. */
  delivery_area: DeliveryArea | null;
  payment_status: "pending_collection" | "collected";
  coupon_code: string | null;
  totals: CartTotals;
  items: OrderItem[];
  vendor_orders: { id: string; vendor: VendorRef; status: VendorOrderStatus; shipping: Cents; total: Cents; tracking: Tracking | null }[];
  created_at: string;
  /** Returned only once, from checkout: lets a guest re-open their order. */
  access_key?: string;
}

/** POST /store/checkout. Contact, addresses, note and delivery come from the cart. */
export interface CheckoutRequest {
  /** The total the customer saw; if the server's differs, 409 total_changed with the fresh cart. */
  expected_total: Cents;
  /** The currency it was shown in; checked together with the total. */
  expected_currency: Currency;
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

/** One entry of the vendor switcher. */
export interface AdminVendorRef {
  id: string;
  name: string;
  slug: string;
  active: boolean;
  /** What the vendor sells in now. */
  currency: Currency;
}

/** An organization the user works in, with its vendors (role is per organization). */
export interface AdminOrgRef {
  id: string;
  name: string;
  role: AdminRole;
  vendors: AdminVendorRef[];
}

/** GET /admin/vendors/:vendor: the vendor a vendor screen works in. */
export interface AdminVendorDetail {
  id: string;
  name: string;
  slug: string;
  location: string;
  description: string;
  logo_url: string;
  banner_url: string;
  theme: VendorTheme;
  /** Image paths or links, in order, for themes that show them. */
  photos: string[];
  active: boolean;
  /** What the vendor sells in now. */
  currency: Currency;
  org_id: string;
  org_name: string;
  role: AdminRole;
  /** Shipping settings (plan I3). */
  cod_fee_cents: Cents;
  /** null: one fee everywhere. Set: cod_fee_cents is the fee inside Kathmandu Valley, this one outside. */
  outside_valley_fee_cents: Cents | null;
  /** The delivery company it ships with; null: it delivers itself. */
  shipping_carrier: Carrier | null;
  ship_from: FullAddress | null;
}

/** PUT /admin/vendors/:vendor/shipping. UPS needs a ship-from address. */
export interface AdminVendorShippingInput {
  cod_fee_cents: Cents;
  /** Rupee vendors only; null for one fee everywhere. */
  outside_valley_fee_cents: Cents | null;
  /** "": none. */
  shipping_carrier: Carrier | "";
  ship_from: FullAddress | null;
  /** The currency the fee was typed in; after a switch elsewhere the server answers 409 `currency_changed`. */
  currency: Currency;
}

/** Super admin: the package used for products without weight or size (grams, millimetres). */
export interface StandardPackage {
  standard_weight_g: number;
  standard_length_mm: number;
  standard_width_mm: number;
  standard_height_mm: number;
}

/** Super admin: the store's credentials with a carrier. No answer ever contains the secret. */
export interface CarrierSettings {
  carrier: Carrier;
  /** false: the server has no SETTINGS_KEY. */
  can_save: boolean;
  /** true: the carrier is on. false: nothing saved, or the saved secret can't be read any more. */
  secret_saved: boolean;
  /** "" when nothing usable is saved. */
  client_id: string;
  account_number: string;
  environment: "test" | "production";
}

/** An empty client_secret keeps the saved one. */
export type CarrierSettingsInput = Pick<CarrierSettings, "client_id" | "account_number" | "environment"> & { client_secret: string };

/** What org members edit on their vendor page. */
export interface AdminVendorProfileInput {
  location: string;
  description: string;
  logo_url: string;
  banner_url: string;
  theme: VendorTheme;
  /** Image paths or links, in order, for themes that show them. */
  photos: string[];
}

/** The vendor the vendor screens work in (from /admin/me). */
export interface AdminCurrentVendor extends AdminVendorRef {
  org_id: string;
  org_name: string;
  role: AdminRole;
}

/** A super admin acting as a vendor (owner rights there) for at most two hours. */
export interface AdminActing {
  vendor_id: string;
  vendor_name: string;
  org_name: string;
  started_at: string;
  expires_at: string;
}

export interface AdminMe {
  id: string;
  email: string;
  name: string;
  is_super_admin: boolean;
  /** The vendor switcher. A super admin has none, except the vendor they act as. */
  orgs: AdminOrgRef[];
  acting: AdminActing | null;
}

/** GET /admin/platform/users: one account, with its organizations and vendors as text. */
export interface AdminUserRow {
  id: string;
  email: string;
  name: string;
  is_super_admin: boolean;
  created_at: string;
  has_password: boolean;
  locked: boolean;
  /** "Northwind Collective (owner), …"; empty for customers. */
  org_names: string;
  vendor_names: string;
}

// ── Lists ────────────────────────────────────────────────────────────

/** Query of every paged list. sort is "field" or "-field" (descending), from the list's allow-list. */
export interface ListParams {
  page?: number;
  per_page?: number;
  sort?: string;
  q?: string;
}

/** Envelope of every paged list. */
export interface ListResponse<T> {
  items: T[];
  total: number;
  page: number;
  per_page: number;
  sort: string;
}

export type AdminUserList = ListResponse<AdminUserRow>;

export interface AdminUserParams extends ListParams {
  kind?: AdminUserKind;
}

export interface AdminOrderParams extends ListParams {
  status?: VendorOrderStatus;
  /** YYYY-MM-DD, inclusive. */
  from?: string;
  to?: string;
}

export interface AdminPlatformOrderParams extends AdminOrderParams {
  vendor_id?: string;
}

export interface AdminProductParams extends ListParams {
  status?: AdminProduct["status"];
  category_id?: string;
}

export interface AdminPlatformProductParams extends AdminProductParams {
  vendor_id?: string;
}

export interface AdminVendorParams extends ListParams {
  org_id?: string;
  /** Booleans also come as "true"/"false" straight from the URL. */
  active?: boolean | "true" | "false";
}

export interface AdminCouponParams extends ListParams {
  active?: boolean | "true" | "false";
}

export interface AdminAuditParams {
  cursor?: string;
  /** Actor email contains. */
  q?: string;
  vendor_id?: string;
  action?: AdminAuditRow["action"];
  failed?: boolean | "true" | "false";
  from?: string;
  to?: string;
}

/** The audit feed: newest first; next_cursor fetches the next (older) page. */
export interface AdminAuditPage {
  items: AdminAuditRow[];
  next_cursor: string | null;
}

/** GET /admin/platform/users/:id */
export interface AdminUserDetail {
  id: string;
  email: string;
  name: string;
  is_super_admin: boolean;
  has_password: boolean;
  locked_until: string | null;
  created_at: string;
  orgs: AdminOrgRef[];
}

export type AdminUserKind = "admin" | "customer" | "super_admin";

/** One masquerade audit row: start, exit, or a change made while acting. */
export interface AdminAuditRow {
  id: number;
  actor_email: string;
  acting_vendor_id: string | null;
  vendor_name: string;
  action: "act.start" | "act.exit" | "request";
  method: string;
  path: string;
  route: string;
  status: number;
  created_at: string;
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
  currency: Currency;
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

export interface AdminOrderList extends ListResponse<AdminOrderRow> {
  /** Per status, plus "all", for the current search and dates (not narrowed by the status filter). */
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
  shipping_address: FullAddress;
  billing_address: BillingAddress;
  note: string;
  coupon_code: string | null;
  shipping_method: ShippingMethod;
  delivery_area: DeliveryArea | null;
  subtotal_cents: Cents;
  discount_cents: Cents;
  /** This vendor's share of shipping. Commission is on products only. */
  shipping_cents: Cents;
  total_cents: Cents;
  commission_cents: Cents;
  currency: Currency;
  tracking: Tracking | null;
  created_at: string;
  updated_at: string;
  items: AdminOrderLine[];
  /** Newest first. */
  timeline: TimelineEntry[];
  customer_history: CustomerHistory;
}

/**
 * This vendor's other orders with the same account, email or phone. A hint: guests can type anyone's.
 * came_back is part of cancelled: out for delivery first, then cancelled.
 */
export interface CustomerHistory {
  orders: number;
  collected: number;
  cancelled: number;
  open: number;
  came_back: number;
}

export interface TimelineEmail {
  kind: "email";
  /** When it was sent, or queued while it isn't. */
  at: string;
  id: number;
  email: "order_confirmation" | "vendor_new_order" | "package_status";
  /** package_status: what the email says. */
  status?: VendorOrderStatus;
  /** superseded: dropped, because the order changed before it could be sent. */
  state: "sending" | "retrying" | "sent" | "not_sent" | "superseded";
  /** The mail server's words; super admins only. */
  error?: string;
}

/** One line of a package's history. */
export type TimelineEntry =
  | { kind: "placed"; at: string }
  | { kind: "status"; at: string; by: string; from: VendorOrderStatus; to: VendorOrderStatus }
  /** A missing from or to: no number. */
  | { kind: "tracking"; at: string; by: string; from?: string; to?: string }
  | { kind: "note"; at: string; by: string; text: string }
  | TimelineEmail;

export interface AdminProduct {
  id: string;
  slug: string;
  title: string;
  status: "draft" | "active" | "archived";
  price_cents: Cents;
  /** What the price was typed in. The vendor may have switched since; then the product is not on the store. */
  currency: Currency;
  image_url: string;
  updated_at: string;
  vendor_id: string;
  vendor_name: string;
  total_stock: number;
  category_names: string[];
}

// ── Accounts (customers and admins share one sign-in) ───────────────

export interface Account {
  id: string;
  email: string;
  name: string;
  is_super_admin: boolean;
  /** Can open the admin (super admin or member of an organization). */
  is_admin: boolean;
}

export interface AccountOrder {
  number: string;
  total: Cents;
  currency: Currency;
  item_count: number;
  /** Distinct statuses of the order's vendor packages. */
  statuses: VendorOrderStatus[];
  created_at: string;
}

// ── Admin: catalog editing ──────────────────────────────────────────

export type ProductStatus = "draft" | "active" | "archived";

export interface AdminCategory {
  id: string;
  parent_id: string | null;
  name: string;
  slug: string;
  position: number;
  product_count: number;
}

export interface AdminVendor {
  id: string;
  org_id: string;
  name: string;
  slug: string;
  location: string;
  notification_email: string | null;
  cod_enabled: boolean;
  commission_bps: number;
  dispatch_sla: "24h" | "48h" | "3-5d";
  active: boolean;
  created_at: string;
  product_count: number;
  /** Platform list only. */
  org_name?: string;
}

export interface AdminVariantForm {
  size: string;
  sku: string;
  stock: number;
  position: number;
  image_id: string | null;
}

/** A product as the edit form loads it. */
export type WeightUnit = "oz" | "kg";
export type DimUnit = "mm" | "cm";

/**
 * Optional shipping details of a product. Stored in grams and millimetres; the units only remember what the vendor
 * typed. A product without weight or size ships as the platform's standard package.
 */
export interface ProductShipping {
  weight_g: number | null;
  length_mm: number | null;
  width_mm: number | null;
  height_mm: number | null;
  weight_unit: WeightUnit;
  dim_unit: DimUnit;
  free_shipping: boolean;
}

/** Uploaded product image (from admin image endpoints). */
export interface AdminProductImage {
  id: string;
  url: string;
  position: number;
}

export interface AdminProductForm extends ProductShipping {
  id: string;
  slug: string;
  vendor_id: string;
  title: string;
  summary: string;
  description: string;
  color: string;
  image_url: string;
  status: ProductStatus;
  price_cents: Cents;
  compare_at_cents: Cents | null;
  /** What the prices were typed in; if it is not the vendor's currency, they have to be typed again. */
  currency: Currency;
  category_ids: string[];
  variants: AdminVariantForm[];
  images: AdminProductImage[];
  /** Send back unchanged on save: a save based on an older version is refused (409). */
  updated_at: string;
}

/** Always saved for the vendor in the path. */
export interface AdminProductInput extends ProductShipping {
  title: string;
  summary: string;
  description: string;
  color: string;
  image_url: string;
  status: ProductStatus;
  price_cents: Cents;
  compare_at_cents: Cents | null;
  /** The vendor's currency, as the form labelled the price. If the vendor has switched since, 409 currency_changed. */
  currency?: Currency;
  category_ids: string[];
  /** stock_was: the stock the form showed for an existing size; the difference is applied. */
  variants: { size: string; sku: string; stock: number; stock_was?: number; image_id?: string | null }[];
  updated_at?: string;
}

// ── Admin: members ──────────────────────────────────────────────────

export type MemberRole = "owner" | "staff";

export interface AdminMember {
  user_id: string;
  email: string;
  name: string;
  role: MemberRole;
  /** false until they set a password from their invitation email. */
  has_password: boolean;
  created_at: string;
}

// ── Admin: platform (super admin) ───────────────────────────────────

export interface AdminOrganization {
  id: string;
  name: string;
  slug: string;
  created_at: string;
  vendor_count: number;
  member_count: number;
  /** A vendor of this org (by name), to reach the org's members; null when it has none. */
  first_vendor_id: string | null;
}

export interface AdminVendorInput {
  org_id?: string;
  name: string;
  location: string;
  /** "" sends no vendor emails. */
  notification_email: string;
  cod_enabled: boolean;
  commission_bps: number;
  dispatch_sla: "24h" | "48h" | "3-5d";
  active: boolean;
}

export interface AdminCoupon {
  id: string;
  code: string;
  kind: "percent" | "fixed";
  /** percent: 1–100; fixed: US cents. */
  value: number;
  /** US cents. */
  min_subtotal_cents: Cents;
  max_uses: number | null;
  used_count: number;
  expires_at: string | null;
  active: boolean;
  created_at: string;
}

export type AdminCouponInput = Omit<AdminCoupon, "id" | "used_count" | "created_at">;

/** Another website that sells through /v1. */
export interface AdminApiClient {
  id: string;
  name: string;
  /** Public: it names the website, it is no password. */
  key: string;
  /** Where browsers may call from. Empty: only a server calls. */
  origins: string[];
  /** The website's own order page, with {number} in it; "" = no link in the email. */
  order_url: string;
  email_customer: boolean;
  email_vendor: boolean;
  active: boolean;
  created_at: string;
}

export type AdminApiClientInput = Omit<AdminApiClient, "id" | "key" | "created_at">;

export interface AdminCategoryInput {
  name: string;
  slug?: string;
  parent_id: string | null;
  position: number;
}
