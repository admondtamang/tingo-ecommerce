"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useCallback, useEffect, useState } from "react";
import { ArrowLeft, Archive, ExternalLink, Plus, Trash2 } from "lucide-react";
import { ApiRequestError, adminApi, errorMessage } from "@/lib/api";
import { isRemote } from "@/lib/format";
import type { AdminCategory, AdminProductForm, AdminProductInput, AdminVendor, ProductStatus } from "@/lib/types";
import { SelectField, TextField, apiFailure, centsToInput, parseMoney, type FieldErrors } from "../form";
import { Notice, cls } from "../ui";
import { AdminHeader, useOnUnauthorized, useOrg } from "./admin-shell";

interface SizeRow {
  key: string;
  size: string;
  sku: string;
  stock: string;
  /** Stock the form loaded for an existing size: the server applies (stock - was). */
  was?: number;
}

interface Draft {
  vendor_id: string;
  title: string;
  summary: string;
  description: string;
  color: string;
  image_url: string;
  status: ProductStatus;
  price: string;
  compare_at: string;
  category_ids: string[];
  sizes: SizeRow[];
}

let rowSeq = 0;
const newRow = (r: Partial<SizeRow> = {}): SizeRow => ({ key: `r${++rowSeq}`, size: "", sku: "", stock: "0", ...r });

function toDraft(p: AdminProductForm): Draft {
  return {
    vendor_id: p.vendor_id,
    title: p.title,
    summary: p.summary,
    description: p.description,
    color: p.color,
    image_url: p.image_url,
    status: p.status,
    price: centsToInput(p.price_cents),
    compare_at: centsToInput(p.compare_at_cents),
    category_ids: p.category_ids,
    sizes: p.variants.map((v) => newRow({ size: v.size, sku: v.sku, stock: String(v.stock), was: v.stock })),
  };
}

const emptyDraft = (vendorId: string): Draft => ({
  vendor_id: vendorId,
  title: "",
  summary: "",
  description: "",
  color: "",
  image_url: "",
  status: "draft",
  price: "",
  compare_at: "",
  category_ids: [],
  sizes: [newRow()],
});

/** Client-side checks for what the browser can tell; the server re-checks everything. */
function toInput(d: Draft, updatedAt?: string): { input?: AdminProductInput; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const price = parseMoney(d.price);
  if (Number.isNaN(price)) errors.price_cents = "Enter a price like 48 or 48.50.";
  const compare = d.compare_at.trim() ? parseMoney(d.compare_at) : null;
  if (compare !== null && Number.isNaN(compare)) errors.compare_at_cents = "Enter a price like 60, or leave empty.";
  const variants = d.sizes.map((r, i) => {
    const stock = Number(r.stock);
    if (!/^\d+$/.test(r.stock.trim())) errors[`variants.${i}.stock`] = "Enter a whole number.";
    return { size: r.size.trim(), sku: r.sku.trim(), stock, ...(r.was !== undefined ? { stock_was: r.was } : {}) };
  });
  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    input: {
      vendor_id: d.vendor_id,
      title: d.title.trim(),
      summary: d.summary.trim(),
      description: d.description.trim(),
      color: d.color.trim(),
      image_url: d.image_url.trim(),
      status: d.status,
      price_cents: price,
      compare_at_cents: compare,
      category_ids: d.category_ids,
      variants,
      ...(updatedAt ? { updated_at: updatedAt } : {}),
    },
  };
}

export function ProductFormView({ productId }: { productId?: string }) {
  const org = useOrg();
  const router = useRouter();
  const onUnauthorized = useOnUnauthorized();
  const [vendors, setVendors] = useState<AdminVendor[] | null>(null);
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [loaded, setLoaded] = useState<AdminProductForm | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<{ text: string; reload?: boolean } | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [vs, cats, p] = await Promise.all([
        adminApi.vendors(org.id),
        adminApi.categories(),
        productId ? adminApi.product(org.id, productId) : Promise.resolve(null),
      ]);
      setVendors(vs);
      setCategories(cats);
      setLoaded(p);
      setDraft(p ? toDraft(p) : emptyDraft(vs[0]?.id ?? ""));
      setErrors({});
      setFailure(null);
    } catch (err) {
      if (!onUnauthorized(err)) setFailure({ text: errorMessage(err) });
    }
  }, [org.id, productId, onUnauthorized]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading data on mount
    load();
  }, [load]);

  if (!draft || !vendors) {
    return (
      <>
        <AdminHeader title={productId ? "Edit product" : "New product"} />
        <div className="p-4 md:p-8">{failure ? <Notice>{failure.text}</Notice> : <div className="h-96 rounded-xl bg-surface-container animate-pulse" />}</div>
      </>
    );
  }

  const set = <K extends keyof Draft>(k: K) => (v: Draft[K]) => {
    setSaved(false);
    setDraft((d) => (d ? { ...d, [k]: v } : d));
  };
  const setRow = (key: string, patch: Partial<SizeRow>) => {
    setSaved(false);
    setDraft((d) => (d ? { ...d, sizes: d.sizes.map((r) => (r.key === key ? { ...r, ...patch } : r)) } : d));
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const { input, errors: local } = toInput(draft, loaded?.updated_at);
    setErrors(local);
    setFailure(null);
    if (!input) {
      setFailure({ text: "Please fix the highlighted fields." });
      return;
    }
    setBusy(true);
    try {
      if (loaded) {
        const p = await adminApi.updateProduct(org.id, loaded.id, input);
        setLoaded(p);
        setDraft(toDraft(p));
        setSaved(true);
      } else {
        const p = await adminApi.createProduct(org.id, input);
        router.replace(`/admin/products/${p.id}`);
      }
    } catch (err) {
      if (onUnauthorized(err)) return;
      const f = apiFailure(err);
      setErrors(f.fields);
      const conflict = err instanceof ApiRequestError && err.status === 409;
      setFailure({ text: f.message, reload: conflict });
    } finally {
      setBusy(false);
    }
  }

  async function archive() {
    if (!loaded || !window.confirm(`Archive “${loaded.title}”? It disappears from the store; past orders keep it.`)) return;
    setBusy(true);
    try {
      await adminApi.archiveProduct(org.id, loaded.id);
      await load();
    } catch (err) {
      if (!onUnauthorized(err)) setFailure({ text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const err = (k: string) => errors[k];
  const parents = categories.filter((c) => !c.parent_id);
  const childrenOf = (id: string) => categories.filter((c) => c.parent_id === id);

  return (
    <>
      <AdminHeader title={loaded ? loaded.title : "New product"}>
        <Link href="/admin/products" className={cls.btnSecondary}>
          <ArrowLeft className="size-[18px]" aria-hidden="true" />
          <span className="hidden sm:inline">Products</span>
        </Link>
      </AdminHeader>
      <form onSubmit={save} noValidate className="p-4 md:p-8 grid gap-6 lg:grid-cols-[1fr_340px] items-start">
        <div className="flex flex-col gap-6 min-w-0">
          <section className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`}>
            <h2 className="text-title-lg font-semibold">Details</h2>
            <TextField id="title" label="Title" value={draft.title} onChange={set("title")} error={err("title")} maxLength={120} />
            <TextField id="summary" label="Summary" optional value={draft.summary} onChange={set("summary")} error={err("summary")} maxLength={200} hint="One line, shown on product cards." />
            <div>
              <label htmlFor="description" className={cls.label}>
                Description <span className="font-normal text-on-surface-variant">(optional)</span>
              </label>
              <textarea
                id="description"
                value={draft.description}
                onChange={(e) => set("description")(e.target.value)}
                rows={5}
                maxLength={5000}
                aria-invalid={!!err("description")}
                className={`${cls.input} h-auto py-3`}
              />
              {err("description") && <p className="mt-1 font-body text-body-sm text-error">{err("description")}</p>}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField id="color" label="Color" optional value={draft.color} onChange={set("color")} error={err("color")} maxLength={40} />
              <SelectField id="vendor" label="Vendor" value={draft.vendor_id} onChange={set("vendor_id")} error={err("vendor_id")}>
                {vendors.length === 0 && <option value="">No vendors in this organization</option>}
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </SelectField>
            </div>
          </section>

          <section className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`}>
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-title-lg font-semibold">Sizes & stock</h2>
              <button type="button" className={cls.btnSecondary} onClick={() => set("sizes")([...draft.sizes, newRow()])} disabled={draft.sizes.length >= 20}>
                <Plus className="size-[18px]" aria-hidden="true" />
                Add size
              </button>
            </div>
            {err("variants") && <Notice>{err("variants")}</Notice>}
            <p className="font-body text-body-sm text-on-surface-variant">
              Stock changes are applied as a difference, so units sold while you edit are not lost.
            </p>
            <div className="flex flex-col gap-3">
              <div className="hidden sm:grid grid-cols-[1fr_1.4fr_110px_40px] gap-3 font-body text-label-md font-semibold text-on-surface-variant">
                <span>Size</span>
                <span>SKU</span>
                <span>Stock</span>
                <span className="sr-only">Remove</span>
              </div>
              {draft.sizes.map((r, i) => (
                <fieldset key={r.key} className="grid grid-cols-2 sm:grid-cols-[1fr_1.4fr_110px_40px] gap-3 items-start border-b sm:border-0 border-outline-variant pb-3 sm:pb-0">
                  <legend className="sr-only">Size {i + 1}</legend>
                  <RowInput label="Size" id={`size-${r.key}`} value={r.size} onChange={(v) => setRow(r.key, { size: v })} error={err(`variants.${i}.size`)} placeholder="M" />
                  <RowInput label="SKU" id={`sku-${r.key}`} value={r.sku} onChange={(v) => setRow(r.key, { sku: v.toUpperCase() })} error={err(`variants.${i}.sku`)} placeholder="KL-TEE-M" />
                  <RowInput
                    label="Stock"
                    id={`stock-${r.key}`}
                    value={r.stock}
                    onChange={(v) => setRow(r.key, { stock: v })}
                    error={err(`variants.${i}.stock`)}
                    inputMode="numeric"
                  />
                  <button
                    type="button"
                    onClick={() => set("sizes")(draft.sizes.filter((x) => x.key !== r.key))}
                    disabled={draft.sizes.length === 1}
                    aria-label={`Remove size ${r.size || i + 1}`}
                    className="size-10 sm:size-12 grid place-items-center rounded-lg text-on-surface-variant hover:bg-surface-container-low disabled:opacity-40"
                  >
                    <Trash2 className="size-[18px]" aria-hidden="true" />
                  </button>
                </fieldset>
              ))}
            </div>
          </section>

          <section className={`${cls.card} p-5 md:p-6 flex flex-col gap-3`}>
            <h2 className="text-title-lg font-semibold">Categories</h2>
            {err("category_ids") && <Notice>{err("category_ids")}</Notice>}
            <div className="flex flex-col gap-2">
              {parents.map((p) => (
                <div key={p.id} className="flex flex-col gap-2">
                  <CategoryCheck cat={p} draft={draft} onChange={set("category_ids")} />
                  {childrenOf(p.id).map((c) => (
                    <div key={c.id} className="pl-6">
                      <CategoryCheck cat={c} draft={draft} onChange={set("category_ids")} />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </section>
        </div>

        <aside className="flex flex-col gap-6 min-w-0 lg:sticky lg:top-6">
          <section className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`}>
            <SelectField id="status" label="Status" value={draft.status} onChange={(v) => set("status")(v as ProductStatus)} error={err("status")}>
              <option value="draft">Draft (hidden)</option>
              <option value="active">Active (on the store)</option>
              <option value="archived">Archived</option>
            </SelectField>
            <TextField id="price" label="Price (USD)" inputMode="decimal" value={draft.price} onChange={set("price")} error={err("price_cents")} placeholder="48.00" />
            <TextField
              id="compare_at"
              label="Compare-at price"
              optional
              inputMode="decimal"
              value={draft.compare_at}
              onChange={set("compare_at")}
              error={err("compare_at_cents")}
              hint="Shown struck through when higher than the price."
            />
            <TextField
              id="image_url"
              label="Image"
              value={draft.image_url}
              onChange={set("image_url")}
              error={err("image_url")}
              placeholder="/products/tee.jpg or https://…"
            />
            {draft.image_url.trim() && (draft.image_url.startsWith("/") || draft.image_url.startsWith("https://")) && !err("image_url") && (
              <div className="relative aspect-[4/5] w-32 rounded-lg overflow-hidden bg-surface-container-low border border-outline-variant">
                <Image src={draft.image_url.trim()} unoptimized={isRemote(draft.image_url.trim())} alt="Preview" fill sizes="128px" className="object-cover" />
              </div>
            )}
            {failure && (
              <Notice>
                {failure.text}{" "}
                {failure.reload && (
                  <button type="button" onClick={load} className="underline font-semibold">
                    Reload
                  </button>
                )}
              </Notice>
            )}
            {saved && <Notice tone="info">Saved.</Notice>}
            <button type="submit" className={cls.btnPrimary} disabled={busy || vendors.length === 0}>
              {busy ? "Saving…" : loaded ? "Save changes" : "Create product"}
            </button>
          </section>
          {loaded && (
            <section className={`${cls.card} p-5 flex flex-col gap-2`}>
              {loaded.status === "active" && (
                <Link href={`/products/${loaded.slug}`} className="inline-flex items-center gap-2 font-body text-label-lg font-semibold text-primary hover:underline">
                  <ExternalLink className="size-4" aria-hidden="true" />
                  View on the store
                </Link>
              )}
              {loaded.status !== "archived" && (
                <button type="button" onClick={archive} disabled={busy} className="inline-flex items-center gap-2 font-body text-label-lg font-semibold text-error hover:underline self-start">
                  <Archive className="size-4" aria-hidden="true" />
                  Archive product
                </button>
              )}
            </section>
          )}
        </aside>
      </form>
    </>
  );
}

function RowInput({
  label,
  id,
  value,
  onChange,
  error,
  ...rest
}: { label: string; id: string; value: string; onChange: (v: string) => void; error?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value">) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="sm:sr-only block mb-1 font-body text-label-md font-semibold">
        {label}
      </label>
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-err` : undefined}
        className={cls.input}
        {...rest}
      />
      {error && (
        <p id={`${id}-err`} className="mt-1 font-body text-body-sm text-error">
          {error}
        </p>
      )}
    </div>
  );
}

function CategoryCheck({ cat, draft, onChange }: { cat: AdminCategory; draft: Draft; onChange: (ids: string[]) => void }) {
  const checked = draft.category_ids.includes(cat.id);
  return (
    <label className="inline-flex items-center gap-2 font-body text-body-md cursor-pointer">
      <input
        type="checkbox"
        checked={checked}
        onChange={() => onChange(checked ? draft.category_ids.filter((x) => x !== cat.id) : [...draft.category_ids, cat.id])}
        className="size-4 accent-primary"
      />
      {cat.name}
    </label>
  );
}

export function ProductEditView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  // key: a different product starts from a fresh form.
  return <ProductFormView key={id} productId={id} />;
}
