/** Which products a shop page shows: its category, order and page, kept in the address so links and Back work. */
export type ShopSort = "new" | "price" | "-price";
export type Shop = { category?: string; sort: ShopSort; page: number };

/** Products, vendors and orders that load at a time. */
export const PER_PAGE = 24;

/** What a sort menu offers. */
export const sorts: { value: ShopSort; label: string }[] = [
  { value: "new", label: "Newest" },
  { value: "price", label: "Price: low to high" },
  { value: "-price", label: "Price: high to low" },
];

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** "2" → 2; anything that is not a page is the first. */
export function readPage(search: Search): number {
  return /^[1-9]\d{0,5}$/.test(one(search.page)) ? Number(one(search.page)) : 1;
}

/** Reads the address. What it does not know is left out, so a mistyped link shows the first page, not an error. */
export function readShop(search: Search): Shop {
  const category = one(search.category);
  return {
    category: /^[a-z0-9-]{1,100}$/.test(category) ? category : undefined,
    sort: sorts.find((s) => s.value === one(search.sort))?.value ?? "new",
    page: readPage(search),
  };
}

export function shopHref(path: string, { category, sort, page }: Shop): string {
  const q = new URLSearchParams();
  if (category) q.set("category", category);
  if (sort !== "new") q.set("sort", sort);
  if (page > 1) q.set("page", String(page));
  return q.size ? `${path}?${q}` : path;
}

/** The same, as the product list of the API wants it. */
export const shopParams = ({ category, sort, page }: Shop, vendor?: string) => ({
  vendor,
  category,
  sort: sort === "new" ? "-created_at" : sort,
  page,
  per_page: PER_PAGE,
});
