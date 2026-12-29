"use client";

import { useQuery } from "@tanstack/react-query";
import { FilterSelect } from "@/components/ds/table-toolbar";
import { adminApi } from "@/lib/api";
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
  const options = (vendors.data ?? []).map((v) => ({ value: v.id, label: v.name }));
  return <FilterSelect id="vendor-filter" label="Vendor" allLabel="All vendors" value={value} onChange={onChange} options={options} />;
}

/** Narrow a product list to a category (its subcategories included). */
export function CategoryFilter({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const cats = useCategories().data ?? [];
  const options = cats
    .filter((c) => !c.parent_id)
    .flatMap((p) => [{ value: p.id, label: p.name }, ...cats.filter((c) => c.parent_id === p.id).map((c) => ({ value: c.id, label: c.name, note: p.name }))]);
  return <FilterSelect id="category-filter" label="Category" allLabel="All categories" value={value} onChange={onChange} options={options} />;
}
