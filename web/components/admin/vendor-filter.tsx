"use client";

import { useQuery } from "@tanstack/react-query";
import { adminApi } from "@/lib/api";
import { FilterSelect } from "./list/search-input";
import { adminKeys } from "./query-keys";

const optionParams = { per_page: 100, sort: "name" } as const;

/** Every vendor (up to 100, by name) for filter dropdowns. */
export function useVendorOptions() {
  return useQuery({
    queryKey: adminKeys.platform("vendors", optionParams),
    queryFn: () => adminApi.platform.vendors(optionParams),
    staleTime: 60_000,
    select: (d) => d.items,
  });
}

/** Every organization (up to 100, by name) for forms and filters. */
export function useOrgOptions() {
  return useQuery({
    queryKey: adminKeys.platform("orgs", optionParams),
    queryFn: () => adminApi.platform.orgs(optionParams),
    staleTime: 60_000,
    select: (d) => d.items,
  });
}

/** Categories (a small tree) for filters and the product form. */
export function useCategories() {
  return useQuery({ queryKey: adminKeys.categories(), queryFn: adminApi.categories, staleTime: 5 * 60_000 });
}

/** Platform screens: narrow a list to one vendor ("" = all vendors). */
export function VendorFilter({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const vendors = useVendorOptions();
  return (
    <FilterSelect id="vendor-filter" label="Vendor" value={value} onChange={onChange}>
      <option value="">All vendors</option>
      {vendors.data?.map((v) => (
        <option key={v.id} value={v.id}>
          {v.name}
        </option>
      ))}
    </FilterSelect>
  );
}

/** Narrow a product list to a category (its subcategories included). */
export function CategoryFilter({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const cats = useCategories();
  const parents = cats.data?.filter((c) => !c.parent_id) ?? [];
  return (
    <FilterSelect id="category-filter" label="Category" value={value} onChange={onChange}>
      <option value="">All categories</option>
      {parents.map((p) => [
        <option key={p.id} value={p.id}>
          {p.name}
        </option>,
        ...(cats.data ?? [])
          .filter((c) => c.parent_id === p.id)
          .map((c) => (
            <option key={c.id} value={c.id}>
              {"  "}
              {c.name}
            </option>
          )),
      ])}
    </FilterSelect>
  );
}
