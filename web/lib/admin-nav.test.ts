/** Run with: node --test lib/admin-nav.test.ts */
import assert from "node:assert/strict";
import { test } from "node:test";

const { navPath } = (await import("./admin-nav.ts" as string)) as typeof import("./admin-nav");

const lists = ["orders", "products", "categories", "coupons", "orgs", "vendors", "users", "shipping", "developers", "audit"];
/** The rows a page selects, by the sidebar's own rule. */
const selected = (pathname: string) => lists.filter((l) => navPath(pathname).startsWith(`/admin/platform/${l}`));

test("every platform page selects its own row", () => {
  for (const l of lists) assert.deepEqual(selected(`/admin/platform/${l}`), [l]);
});

test("a page below a list selects that list, for one vendor too", () => {
  const id = "0b8e0c6e-5a0b-4c55-9d5e-2f1f4b1f0a11";
  assert.deepEqual(selected("/admin/platform/orders/T-1001"), ["orders"]);
  assert.deepEqual(selected(`/admin/platform/users/${id}`), ["users"]);
  assert.deepEqual(selected(`/admin/platform/v/${id}/orders/${id}`), ["orders"]);
  assert.deepEqual(selected(`/admin/platform/v/${id}/products/${id}`), ["products"]);
  assert.deepEqual(selected(`/admin/platform/v/${id}/members`), ["orgs"]);
});

test("a vendor's own pages stay as they are", () => {
  for (const path of ["/admin/orders", "/admin/orders/7", "/admin/products/new", "/admin/store-page", "/admin/members"]) assert.equal(navPath(path), path);
});
