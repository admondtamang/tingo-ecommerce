"use client";

import Image from "next/image";
import Link from "next/link";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useMemo } from "react";
import { Eye, Pencil, Plus, X } from "lucide-react";
import { adminApi, errorMessage } from "@/lib/api";
import { isRemote, money } from "@/lib/format";
import type { AdminProduct, ProductStatus } from "@/lib/types";
import { Notice, cls } from "../ui";
import { AdminHeader, useVendor } from "./admin-shell";
import { DataTable, Pagination } from "./list/data-table";
import { FilterSelect, SearchInput } from "./list/search-input";
import { useListParams } from "./list/use-list-params";
import { adminKeys } from "./query-keys";
import { CategoryFilter, VendorFilter } from "./vendor-filter";

const productStatus = {
  active: "bg-success-container text-on-success-container",
  draft: "bg-surface-container-high text-on-surface",
  archived: "bg-surface-container text-on-surface-variant",
} as const;

const filters = ["status", "category_id", "vendor_id"] as const;
const sorts = [
  { value: "-updated_at", label: "Recently updated" },
  { value: "title", label: "Title A–Z" },
  { value: "price", label: "Lowest price" },
  { value: "-price", label: "Highest price" },
  { value: "stock", label: "Lowest stock" },
];

/** One vendor's catalog. */
export function ProductsView() {
  const vendor = useVendor();
  return <ProductsScreen vendorId={vendor.id} />;
}

/** Super admins: every vendor's products. Editing one works as TINGO admin (audited). */
export function PlatformProductsView() {
  return <ProductsScreen />;
}

const col = createColumnHelper<AdminProduct>();
const iconLink = "inline-flex size-9 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-low";

function StatusPill({ status }: { status: ProductStatus }) {
  return <span className={`rounded-full px-2.5 py-0.5 text-label-sm font-semibold capitalize ${productStatus[status]}`}>{status}</span>;
}

function ProductsScreen({ vendorId }: { vendorId?: string }) {
  const platform = !vendorId;
  const lp = useListParams({ defaultSort: "-updated_at", filters });
  const params = lp.params as typeof lp.params & { status?: ProductStatus };
  const editHref = (p: AdminProduct) => (platform ? `/admin/platform/v/${p.vendor_id}/products/${p.id}` : `/admin/products/${p.id}`);

  const query = useQuery({
    queryKey: vendorId ? adminKeys.vendorList(vendorId, "products", params) : adminKeys.platform("products", params),
    queryFn: () => (vendorId ? adminApi.products(vendorId, params) : adminApi.platform.products(params)),
    placeholderData: keepPreviousData,
  });
  const data = query.data;

  const columns = useMemo(
    () => [
      col.accessor("title", {
        id: "title",
        header: "Product",
        enableSorting: true,
        cell: (c) => {
          const p = c.row.original;
          return (
            <span className="flex items-center gap-3">
              <Image src={p.image_url} unoptimized={isRemote(p.image_url)} alt="" width={40} height={40} className="size-10 rounded-lg object-cover bg-surface-container" />
              <Link href={platform ? `/admin/platform/v/${p.vendor_id}/products/${p.id}` : `/admin/products/${p.id}`} className="font-semibold hover:text-primary hover:underline">
                {p.title}
              </Link>
            </span>
          );
        },
      }),
      col.accessor("category_names", {
        header: "Category",
        cell: (c) => (
          <span className="flex flex-wrap gap-1">
            {c.getValue().map((n) => (
              <span key={n} className="rounded-full border border-outline-variant px-2 py-0.5 text-label-sm">
                {n}
              </span>
            ))}
          </span>
        ),
      }),
      ...(platform ? [col.accessor("vendor_name", { header: "Vendor" })] : []),
      col.accessor("status", { header: "Status", cell: (c) => <StatusPill status={c.getValue()} /> }),
      col.accessor("price_cents", {
        id: "price",
        header: "Price",
        enableSorting: true,
        cell: (c) => <span className="font-mono text-mono-md tabular-nums">{money(c.getValue(), c.row.original.currency)}</span>,
        meta: { align: "right" },
      }),
      col.accessor("total_stock", {
        id: "stock",
        header: "Stock",
        enableSorting: true,
        cell: (c) => <span className={`font-mono text-mono-md tabular-nums ${c.getValue() === 0 ? "text-error" : ""}`}>{c.getValue()}</span>,
        meta: { align: "right" },
      }),
      col.display({
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: (c) => {
          const p = c.row.original;
          return (
            <span className="flex justify-end">
              <Link href={platform ? `/admin/platform/v/${p.vendor_id}/products/${p.id}` : `/admin/products/${p.id}`} className={iconLink} aria-label={`Edit ${p.title}`}>
                <Pencil className="size-[18px]" aria-hidden="true" />
              </Link>
              {p.status === "active" && (
                <Link href={`/products/${p.slug}`} className={iconLink} aria-label={`View ${p.title} in the store`}>
                  <Eye className="size-[18px]" aria-hidden="true" />
                </Link>
              )}
            </span>
          );
        },
        meta: { align: "right", className: "whitespace-nowrap" },
      }),
    ],
    [platform],
  );

  const filtered = !!(lp.q || lp.filters.status || lp.filters.category_id || lp.filters.vendor_id);
  const empty = `No products${filtered ? "" : " yet"}${lp.q ? ` matching “${lp.q}”` : ""}.`;

  return (
    <>
      <AdminHeader title={platform ? "All products" : "Products"}>
        {!platform && (
          <Link href="/admin/products/new" className={cls.btnPrimary.replace("h-12", "h-10")}>
            <Plus className="size-[18px]" aria-hidden="true" />
            New product
          </Link>
        )}
      </AdminHeader>
      <div className="p-4 md:p-8 flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput value={lp.q} onChange={(q) => lp.set({ q })} label="Search products" placeholder="Search products…" className="w-full sm:w-72" />
          {platform && <VendorFilter value={lp.filters.vendor_id ?? ""} onChange={(v) => lp.set({ vendor_id: v })} />}
          <CategoryFilter value={lp.filters.category_id ?? ""} onChange={(v) => lp.set({ category_id: v })} />
          <FilterSelect id="product-status" label="Status" value={lp.filters.status ?? ""} onChange={(v) => lp.set({ status: v })}>
            <option value="">All</option>
            <option value="active">Active</option>
            <option value="draft">Draft</option>
            <option value="archived">Archived</option>
          </FilterSelect>
          <FilterSelect id="product-sort" label="Sort" value={lp.sort} onChange={(v) => lp.set({ sort: v })} className="md:hidden">
            {sorts.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </FilterSelect>
          {filtered && (
            <button
              type="button"
              onClick={() => lp.set({ q: undefined, status: undefined, category_id: undefined, vendor_id: undefined })}
              className="inline-flex items-center gap-1 h-9 px-3 rounded-lg font-body text-label-md font-semibold text-primary hover:bg-primary/10"
            >
              <X className="size-4" aria-hidden="true" />
              Clear filters
            </button>
          )}
        </div>
        {platform && <p className="font-body text-body-sm text-on-surface-variant">Edit any product directly. Your changes are logged.</p>}

        {query.isError && <Notice>{errorMessage(query.error)}</Notice>}

        <DataTable
          columns={columns}
          data={data?.items}
          sort={lp.sort}
          onSort={(sort) => lp.set({ sort })}
          loading={query.isFetching}
          empty={empty}
          getRowId={(p) => p.id}
          minWidth={platform ? 860 : 760}
          caption="Products"
          card={(p) => (
            <Link href={editHref(p)} className="flex items-center gap-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-3 font-body text-body-md hover:border-primary">
              <Image src={p.image_url} unoptimized={isRemote(p.image_url)} alt="" width={56} height={56} className="size-14 rounded-lg object-cover bg-surface-container" />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold truncate">{p.title}</span>
                <span className="block text-body-sm text-on-surface-variant truncate">
                  {platform ? `${p.vendor_name} · ` : ""}
                  <span className={p.total_stock === 0 ? "text-error" : ""}>{p.total_stock} in stock</span>
                </span>
              </span>
              <span className="flex flex-col items-end gap-1">
                <span className="font-mono text-mono-md tabular-nums">{money(p.price_cents, p.currency)}</span>
                <StatusPill status={p.status} />
              </span>
            </Link>
          )}
        />
        {data && <Pagination page={data.page} perPage={data.per_page} total={data.total} onPage={(page) => lp.set({ page })} onPerPage={(per_page) => lp.set({ per_page })} />}
      </div>
    </>
  );
}
