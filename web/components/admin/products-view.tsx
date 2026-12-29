"use client";

import Image from "next/image";
import Link from "next/link";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useMemo } from "react";
import { Badge } from "@/components/ds/badge";
import { ButtonLink, IconLink } from "@/components/ds/button";
import { cx } from "@/components/ds/cx";
import { DataTable, Pagination } from "@/components/ds/data-table";
import { Add, Box, Edit2, Eye } from "@/components/ds/icons";
import { FilterSelect, SearchInput, TableToolbar } from "@/components/ds/table-toolbar";
import { adminApi, errorMessage } from "@/lib/api";
import { isRemote, money } from "@/lib/format";
import type { AdminProduct, ProductStatus } from "@/lib/types";
import { AdminHeader, useVendor } from "./admin-shell";
import { AdminPage, ListBox, SortSelect } from "./common";
import { useListParams } from "./list/use-list-params";
import { adminKeys } from "./query-keys";
import { CategoryFilter, VendorFilter } from "./vendor-filter";

const statuses = [
  { value: "active", label: "Active" },
  { value: "draft", label: "Draft" },
  { value: "archived", label: "Archived" },
];
const statusVariant = { active: "success", draft: "secondary", archived: "outline" } as const;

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

function StatusBadge({ status }: { status: ProductStatus }) {
  return <Badge variant={statusVariant[status]}>{statuses.find((s) => s.value === status)?.label}</Badge>;
}

function Photo({ product: p, large }: { product: AdminProduct; large?: boolean }) {
  const box = cx("shrink-0 rounded-lg bg-surface-neutral", large ? "size-14" : "size-10");
  // A draft may not have one yet.
  if (!p.image_url) return <span className={cx(box, "grid place-items-center")}><Box className="size-5 text-icon-default" aria-hidden="true" /></span>;
  const px = large ? 56 : 40;
  return <Image src={p.image_url} unoptimized={isRemote(p.image_url)} alt="" width={px} height={px} className={cx(box, "object-cover")} />;
}

function productHref(p: AdminProduct, platform: boolean) {
  return platform ? `/admin/platform/v/${p.vendor_id}/products/${p.id}` : `/admin/products/${p.id}`;
}

const stockColor = (stock: number) => (stock === 0 ? "text-error" : undefined);

function ProductsScreen({ vendorId }: { vendorId?: string }) {
  const platform = !vendorId;
  const lp = useListParams({ defaultSort: "-updated_at", filters });
  const params = lp.params as typeof lp.params & { status?: ProductStatus };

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
        cell: ({ row: { original: p } }) => (
          <span className="flex items-center gap-3">
            <Photo product={p} />
            <Link href={productHref(p, platform)} className="rounded-xs font-semibold text-link underline-offset-5 hover:underline focus-ring">
              {p.title}
            </Link>
          </span>
        ),
        meta: { className: "min-w-60 whitespace-normal" },
      }),
      col.accessor("category_names", { header: "Category", cell: (c) => c.getValue().join(", "), meta: { className: "whitespace-normal" } }),
      ...(platform ? [col.accessor("vendor_name", { header: "Vendor" })] : []),
      col.accessor("status", { header: "Status", cell: (c) => <StatusBadge status={c.getValue()} /> }),
      col.accessor("price_cents", {
        id: "price",
        header: "Price",
        enableSorting: true,
        cell: (c) => <span className="text-heading tabular-nums">{money(c.getValue(), c.row.original.currency)}</span>,
        meta: { align: "right" },
      }),
      col.accessor("total_stock", {
        id: "stock",
        header: "Stock",
        enableSorting: true,
        cell: (c) => <span className={cx("tabular-nums", stockColor(c.getValue()))}>{c.getValue()}</span>,
        meta: { align: "right" },
      }),
      col.display({
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row: { original: p } }) => (
          <span className="inline-flex gap-1">
            <IconLink href={productHref(p, platform)} label={`Edit ${p.title}`} icon={Edit2} />
            {p.status === "active" && <IconLink href={`/products/${p.slug}`} label={`View ${p.title} in the store`} icon={Eye} />}
          </span>
        ),
        meta: { pin: "right" },
      }),
    ],
    [platform],
  );

  const { q } = lp;
  const { status = "", category_id = "", vendor_id = "" } = lp.filters;
  const filtered = !!(status || category_id || vendor_id);
  const empty = `No products${filtered || q ? "" : " yet"}${q ? ` matching “${q}”` : ""}.`;

  return (
    <>
      <AdminHeader title={platform ? "All products" : "Products"}>
        {!platform && (
          <ButtonLink href="/admin/products/new" icon={Add}>
            New product
          </ButtonLink>
        )}
      </AdminHeader>
      <AdminPage>
        {platform && <p className="text-muted">Edit any product directly. Your changes are logged.</p>}
        <ListBox>
          <TableToolbar
            search={<SearchInput value={q} onChange={(q) => lp.set({ q })} label="Search products" placeholder="Search products…" />}
            onClear={filtered ? () => lp.set({ q: undefined, status: undefined, category_id: undefined, vendor_id: undefined }) : undefined}
          >
            {platform && <VendorFilter value={vendor_id} onChange={(v) => lp.set({ vendor_id: v })} />}
            <CategoryFilter value={category_id} onChange={(v) => lp.set({ category_id: v })} />
            <FilterSelect id="product-status" label="Status" allLabel="All statuses" value={status} onChange={(v) => lp.set({ status: v })} options={statuses} />
            <SortSelect id="product-sort" lp={lp} options={sorts} />
          </TableToolbar>
          <DataTable
            columns={columns}
            data={data?.items}
            sort={lp.sort}
            onSort={(sort) => lp.set({ sort })}
            loading={query.isFetching}
            empty={empty}
            error={query.isError ? errorMessage(query.error) : undefined}
            onRetry={() => query.refetch()}
            getRowId={(p) => p.id}
            minWidth={platform ? 860 : 760}
            caption="Products"
            card={(p) => <ProductCard product={p} href={productHref(p, platform)} vendor={platform} />}
          />
          {data && <Pagination page={data.page} perPage={data.per_page} total={data.total} onPage={(page) => lp.set({ page })} onPerPage={(per_page) => lp.set({ per_page })} />}
        </ListBox>
      </AdminPage>
    </>
  );
}

/** One product of the list, on phones. */
function ProductCard({ product: p, href, vendor }: { product: AdminProduct; href: string; vendor: boolean }) {
  return (
    <Link href={href} className="flex items-center gap-3 rounded-xl border border-divider bg-surface-raised p-4 hover:border-control-hover focus-ring">
      <Photo product={p} large />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-heading">{p.title}</span>
        <span className="block truncate text-muted">
          {vendor && `${p.vendor_name} · `}
          <span className={stockColor(p.total_stock)}>{p.total_stock} in stock</span>
        </span>
      </span>
      <span className="flex flex-col items-end gap-1">
        <span className="text-heading tabular-nums">{money(p.price_cents, p.currency)}</span>
        <StatusBadge status={p.status} />
      </span>
    </Link>
  );
}
