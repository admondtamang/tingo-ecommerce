"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Eye, Pencil, Plus, Search } from "lucide-react";
import { adminApi, errorMessage } from "@/lib/api";
import { isRemote, money } from "@/lib/format";
import type { AdminProduct } from "@/lib/types";
import { Notice, cls } from "../ui";
import { AdminHeader, useActAs, useVendor, useOnUnauthorized } from "./admin-shell";
import { VendorFilter } from "./vendor-filter";

const productStatus = {
  active: "bg-success-container text-on-success-container",
  draft: "bg-surface-container-high text-on-surface",
  archived: "bg-surface-container text-on-surface-variant",
} as const;

/** One vendor's catalog. */
export function ProductsView() {
  const vendor = useVendor();
  return <ProductsScreen vendorId={vendor.id} />;
}

/** Super admins: every vendor's products, read-only. Editing one acts as its vendor. */
export function PlatformProductsView() {
  return <ProductsScreen />;
}

function ProductsScreen({ vendorId }: { vendorId?: string }) {
  const platform = !vendorId;
  const actAs = useActAs();
  const [vendorFilter, setVendorFilter] = useState("");
  const onUnauthorized = useOnUnauthorized();
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<AdminProduct[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let alive = true;
    (vendorId ? adminApi.products(vendorId, { q: q || undefined }) : adminApi.platform.products({ q: q || undefined, vendor_id: vendorFilter || undefined }))
      .then((r) => {
        if (!alive) return;
        setRows(r);
        setFailure(null);
      })
      .catch((err) => alive && !onUnauthorized(err) && setFailure(errorMessage(err)));
    return () => {
      alive = false;
    };
  }, [vendorId, vendorFilter, q, onUnauthorized]);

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
      <div className="p-4 md:p-8 flex flex-col gap-5">
        <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
        {platform && <VendorFilter value={vendorFilter} onChange={setVendorFilter} />}
        <label className="relative sm:w-80">
          <span className="sr-only">Search products</span>
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-on-surface-variant" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search products…"
            className="w-full h-10 rounded-lg border border-outline-variant bg-surface-container-lowest pl-9 pr-3 font-body text-body-md focus:outline-none focus:border-primary"
          />
        </label>
        </div>
        {platform && (
          <p className="-mt-2 font-body text-body-sm text-on-surface-variant">Read-only. Editing a product acts as its vendor; changes are logged.</p>
        )}

        {failure && <Notice>{failure}</Notice>}

        <div className="rounded-xl border border-outline-variant bg-surface-container-lowest overflow-x-auto">
          <table className="w-full min-w-[760px] font-body text-body-md">
            <thead className="bg-surface-container-low text-left text-label-md text-on-surface-variant">
              <tr>
                <th className="px-6 py-3 font-semibold">Product</th>
                <th className="px-4 py-3 font-semibold">Category</th>
                <th className="px-4 py-3 font-semibold">Vendor</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Price</th>
                <th className="px-4 py-3 font-semibold text-right">Stock</th>
                <th className="px-6 py-3 font-semibold text-right">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows === null && !failure && (
                <tr>
                  <td colSpan={7} className="px-6 py-10 text-center text-on-surface-variant">
                    Loading…
                  </td>
                </tr>
              )}
              {rows?.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-6 py-10 text-center text-on-surface-variant">
                    No products{q && ` matching “${q}”`}.
                  </td>
                </tr>
              )}
              {rows?.map((p) => (
                <tr key={p.id} className="border-t border-outline-variant">
                  <td className="px-6 py-3">
                    <span className="flex items-center gap-3">
                      <Image src={p.image_url} unoptimized={isRemote(p.image_url)} alt="" width={40} height={40} className="size-10 rounded-lg object-cover bg-surface-container" />
                      {platform ? (
                        <span className="font-semibold">{p.title}</span>
                      ) : (
                        <Link href={`/admin/products/${p.id}`} className="font-semibold hover:text-primary hover:underline">
                          {p.title}
                        </Link>
                      )}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="flex flex-wrap gap-1">
                      {p.category_names.map((c) => (
                        <span key={c} className="rounded-full border border-outline-variant px-2 py-0.5 text-label-sm">
                          {c}
                        </span>
                      ))}
                    </span>
                  </td>
                  <td className="px-4 py-3">{p.vendor_name}</td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-0.5 text-label-sm font-semibold capitalize ${productStatus[p.status]}`}>{p.status}</span>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-mono-md tabular-nums">{money(p.price_cents)}</td>
                  <td className={`px-4 py-3 text-right font-mono text-mono-md tabular-nums ${p.total_stock === 0 ? "text-error" : ""}`}>
                    {p.total_stock}
                  </td>
                  <td className="px-6 py-3 text-right whitespace-nowrap">
                    {platform ? (
                      <button
                        type="button"
                        onClick={() => actAs(p.vendor_id, `/admin/products/${p.id}`)}
                        className="inline-flex size-9 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-low"
                        aria-label={`Edit ${p.title} as ${p.vendor_name} (logged)`}
                        title={`Edit as ${p.vendor_name} (logged)`}
                      >
                        <Pencil className="size-[18px]" aria-hidden="true" />
                      </button>
                    ) : (
                      <Link
                        href={`/admin/products/${p.id}`}
                        className="inline-flex size-9 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-low"
                        aria-label={`Edit ${p.title}`}
                      >
                        <Pencil className="size-[18px]" aria-hidden="true" />
                      </Link>
                    )}
                    {p.status === "active" && (
                      <Link
                      href={`/products/${p.slug}`}
                      className="inline-flex size-9 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-low"
                      aria-label={`View ${p.title} in the store`}
                    >
                      <Eye className="size-[18px]" aria-hidden="true" />
                    </Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
