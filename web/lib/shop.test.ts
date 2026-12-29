/** Run with: node --test lib/shop.test.ts */
import assert from "node:assert/strict";
import { test } from "node:test";

const { readShop, shopHref } = (await import("./shop.ts" as string)) as typeof import("./shop");
const { addRows } = (await import("./use-load-more.ts" as string)) as typeof import("./use-load-more");

test("an address says which products to show, and a wrong one shows the first page", () => {
  assert.deepEqual(readShop({ category: "tops", sort: "-price", page: "3" }), { category: "tops", sort: "-price", page: 3 });
  const first = { category: undefined, sort: "new", page: 1 };
  assert.deepEqual(readShop({}), first);
  for (const page of ["0", "-1", "x", "1.5", "9999999999"]) assert.deepEqual(readShop({ page }), first);
  assert.deepEqual(readShop({ sort: "title", category: "\u0000" }), first);
  assert.equal(readShop({ category: ["tops", "bottoms"] }).category, "tops");
});

test("links leave out what is the default, and lead back to the same products", () => {
  assert.equal(shopHref("/", { sort: "new", page: 1 }), "/");
  assert.equal(shopHref("/vendors/knitlab", { category: "tops", sort: "price", page: 2 }), "/vendors/knitlab?category=tops&sort=price&page=2");
  const shop = { category: "hoodies", sort: "-price", page: 4 } as const;
  assert.deepEqual(readShop(Object.fromEntries(new URLSearchParams(shopHref("/", shop).slice(2)))), shop);
});

test("a product that moved to the next page is not shown twice", () => {
  const id = (n: number) => n;
  assert.deepEqual(addRows([1, 2, 3], [3, 4, 5], id), [1, 2, 3, 4, 5]);
  assert.deepEqual(addRows([1, 2], [], id), [1, 2]);
});
