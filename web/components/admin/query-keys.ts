/**
 * Query keys for admin data. Invalidate a prefix after a change, e.g.
 * adminKeys.vendor(id) after editing any of that vendor's data, or
 * adminKeys.platform("coupons") after a coupon change.
 */
export const adminKeys = {
  all: ["admin"] as const,
  me: () => [...adminKeys.all, "me"] as const,
  categories: () => [...adminKeys.all, "categories"] as const,
  vendor: (vendor: string) => [...adminKeys.all, "vendor", vendor] as const,
  vendorList: (vendor: string, list: "orders" | "products" | "members", params?: object) =>
    [...adminKeys.vendor(vendor), list, ...(params ? [params] : [])] as const,
  vendorItem: (vendor: string, kind: "order" | "product", id: string) => [...adminKeys.vendor(vendor), kind, id] as const,
  platform: (list: string, params?: object) => [...adminKeys.all, "platform", list, ...(params ? [params] : [])] as const,
  user: (id: string) => [...adminKeys.all, "platform", "user", id] as const,
};
