/**
 * In-browser stand-in for the Go store API. It keeps raw cart lines in
 * localStorage and recalculates the full Cart on every call, the same
 * contract the real server follows. Delete this file once the API is live.
 */
import type {
  Cart,
  CartCustomer,
  CartError,
  CheckoutRequest,
  Order,
  ProductDetail,
} from "@/lib/types";
import { coupons, products } from "./data";

interface RawCart {
  version: number;
  lines: { id: string; variant_id: string; quantity: number }[];
  coupon: string | null;
  customer: CartCustomer;
}

const CART_KEY = "tingo.mock.cart";
const ORDERS_KEY = "tingo.mock.orders";

const emptyRaw = (): RawCart => ({ version: 1, lines: [], coupon: null, customer: {} });

function load(): RawCart {
  if (typeof window === "undefined") return emptyRaw();
  try {
    return JSON.parse(localStorage.getItem(CART_KEY) ?? "") as RawCart;
  } catch {
    return emptyRaw();
  }
}

function save(raw: RawCart) {
  raw.version += 1;
  localStorage.setItem(CART_KEY, JSON.stringify(raw));
}

function findVariant(variantId: string): { product: ProductDetail; variant: ProductDetail["variants"][number] } | null {
  for (const product of products) {
    const variant = product.variants.find((v) => v.id === variantId);
    if (variant) return { product, variant };
  }
  return null;
}

export class MockApiError extends Error {
  constructor(public code: string, message: string, public status = 400) {
    super(message);
  }
}

/** Mirror of the server-side CartCalculator. */
function calculate(raw: RawCart): Cart {
  const errors: CartError[] = [];
  const items = raw.lines.flatMap((line) => {
    const found = findVariant(line.variant_id);
    if (!found) return [];
    const { product, variant } = found;
    if (line.quantity > variant.stock) {
      errors.push({
        code: "insufficient_stock",
        message: `Only ${variant.stock} left of ${product.title} (${variant.size}).`,
        item_id: line.id,
      });
    }
    return [
      {
        id: line.id,
        variant_id: variant.id,
        product_id: product.id,
        slug: product.slug,
        title: product.title,
        image_url: product.image_url,
        color: product.color,
        size: variant.size,
        sku: variant.sku,
        vendor: product.vendor,
        unit_price: product.price,
        quantity: line.quantity,
        line_total: product.price * line.quantity,
        max_quantity: variant.stock,
      },
    ];
  });

  const subtotal = items.reduce((s, i) => s + i.line_total, 0);
  let discount = 0;
  let coupon: Cart["coupon"] = null;
  if (raw.coupon) {
    const c = coupons.find((x) => x.code === raw.coupon);
    if (!c) {
      errors.push({ code: "coupon_invalid", message: `Coupon ${raw.coupon} is not valid.` });
    } else if (c.expired) {
      errors.push({ code: "coupon_expired", message: `Coupon ${c.code} has expired.` });
    } else if (subtotal < c.min_subtotal) {
      errors.push({
        code: "coupon_min_subtotal",
        message: `${c.code} needs a subtotal of $${(c.min_subtotal / 100).toFixed(2)}.`,
      });
    } else {
      discount = c.kind === "percent" ? Math.floor((subtotal * c.value) / 100) : Math.min(c.value, subtotal);
      coupon = { code: c.code, description: c.description, discount };
    }
  }

  const vendorMap = new Map<string, Cart["vendors"][number]>();
  for (const i of items) {
    const v = vendorMap.get(i.vendor.id) ?? { vendor: i.vendor, subtotal: 0, item_count: 0 };
    v.subtotal += i.line_total;
    v.item_count += i.quantity;
    vendorMap.set(i.vendor.id, v);
  }

  return {
    version: raw.version,
    items,
    item_count: items.reduce((s, i) => s + i.quantity, 0),
    coupon,
    totals: { subtotal, discount, shipping: 0, total: subtotal - discount, currency: "USD" },
    customer: raw.customer,
    vendors: [...vendorMap.values()],
    errors,
  };
}

const delay = () => new Promise((r) => setTimeout(r, 120));

export const mockStore = {
  async getCart(): Promise<Cart> {
    return calculate(load());
  },

  async addItem(variantId: string, quantity: number): Promise<Cart> {
    await delay();
    const found = findVariant(variantId);
    if (!found || !found.variant.in_stock) throw new MockApiError("unavailable", "This size is out of stock.", 409);
    const raw = load();
    const existing = raw.lines.find((l) => l.variant_id === variantId);
    const next = (existing?.quantity ?? 0) + quantity;
    if (next > found.variant.stock) {
      throw new MockApiError("insufficient_stock", `Only ${found.variant.stock} available in size ${found.variant.size}.`, 409);
    }
    if (existing) existing.quantity = next;
    else raw.lines.push({ id: crypto.randomUUID(), variant_id: variantId, quantity });
    save(raw);
    return calculate(raw);
  },

  async updateItem(itemId: string, quantity: number): Promise<Cart> {
    await delay();
    const raw = load();
    const line = raw.lines.find((l) => l.id === itemId);
    if (!line) throw new MockApiError("not_found", "Item not in cart.", 404);
    const found = findVariant(line.variant_id);
    if (found && quantity > found.variant.stock) {
      throw new MockApiError("insufficient_stock", `Only ${found.variant.stock} available.`, 409);
    }
    line.quantity = quantity;
    save(raw);
    return calculate(raw);
  },

  async removeItem(itemId: string): Promise<Cart> {
    await delay();
    const raw = load();
    raw.lines = raw.lines.filter((l) => l.id !== itemId);
    save(raw);
    return calculate(raw);
  },

  async applyCoupon(code: string): Promise<Cart> {
    await delay();
    const c = coupons.find((x) => x.code === code.trim().toUpperCase());
    if (!c) throw new MockApiError("coupon_invalid", `Coupon ${code} is not valid.`, 422);
    if (c.expired) throw new MockApiError("coupon_expired", `Coupon ${c.code} has expired.`, 422);
    const raw = load();
    raw.coupon = c.code;
    save(raw);
    return calculate(raw);
  },

  async removeCoupon(): Promise<Cart> {
    await delay();
    const raw = load();
    raw.coupon = null;
    save(raw);
    return calculate(raw);
  },

  async updateCustomer(customer: CartCustomer): Promise<Cart> {
    const raw = load();
    raw.customer = { ...raw.customer, ...customer };
    save(raw);
    return calculate(raw);
  },

  async checkout(req: CheckoutRequest): Promise<Order> {
    await delay();
    const cart = calculate(load());
    if (cart.items.length === 0) throw new MockApiError("cart_empty", "Your cart is empty.", 409);
    if (cart.errors.some((e) => !e.code.startsWith("coupon"))) {
      throw new MockApiError("cart_invalid", "Some items in your cart need attention.", 409);
    }
    const orders = loadOrders();
    const number = `TG-${84292 + Object.keys(orders).length}`;
    const order: Order = {
      number,
      email: req.email || null,
      phone: req.phone || null,
      customer_name: req.name,
      shipping_address: req.address,
      note: req.note ?? "",
      payment_method: "cod",
      payment_status: "pending_collection",
      coupon_code: cart.coupon?.code ?? null,
      totals: cart.totals,
      items: cart.items.map((i) => ({
        title: i.title,
        image_url: i.image_url,
        color: i.color,
        size: i.size,
        sku: i.sku,
        quantity: i.quantity,
        unit_price: i.unit_price,
        line_total: i.line_total,
        vendor: i.vendor,
      })),
      vendor_orders: cart.vendors.map((v) => ({ vendor: v.vendor, status: "pending", total: v.subtotal })),
      created_at: new Date().toISOString(),
    };
    orders[number] = order;
    localStorage.setItem(ORDERS_KEY, JSON.stringify(orders));
    localStorage.removeItem(CART_KEY);
    return order;
  },

  async getOrder(number: string): Promise<Order> {
    const order = loadOrders()[number];
    if (!order) throw new MockApiError("not_found", "Order not found.", 404);
    return order;
  },
};

function loadOrders(): Record<string, Order> {
  try {
    return JSON.parse(localStorage.getItem(ORDERS_KEY) ?? "{}");
  } catch {
    return {};
  }
}
