"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Archive, ChevronDown, ChevronUp, ExternalLink, ImagePlus, Plus, Trash2, X } from "lucide-react";
import { ApiRequestError, adminApi, errorMessage } from "@/lib/api";
import { isRemote, money } from "@/lib/format";
import type { AdminCategory, AdminProductForm, AdminProductImage, AdminProductInput, Currency, DimUnit, ProductStatus, WeightUnit } from "@/lib/types";
import { dimToInput, parseDim, parseWeight, weightToInput } from "@/lib/units";
import { SelectField, TextField, apiFailure, centsToInput, parseMoney, type FieldErrors } from "../form";
import { Notice, cls } from "../ui";
import { AdminHeader, useOnUnauthorized, useVendor, useVendorLinks } from "./admin-shell";
import { adminKeys } from "./query-keys";

interface SizeRow {
  key: string;
  size: string;
  sku: string;
  stock: string;
  /** Stock the form loaded for an existing size: the server applies (stock - was). */
  was?: number;
  image_id: string | null;
}

interface Draft {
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
  weight: string;
  weight_unit: WeightUnit;
  length: string;
  width: string;
  height: string;
  dim_unit: DimUnit;
  free_shipping: boolean;
}

let rowSeq = 0;
const newRow = (r: Partial<SizeRow> = {}): SizeRow => ({ key: `r${++rowSeq}`, size: "", sku: "", stock: "0", image_id: null, ...r });

/** Prices typed in another currency than the vendor's current one are left empty: they have to be typed again. */
function toDraft(p: AdminProductForm, currency: Currency): Draft {
  const current = p.currency === currency;
  return {
    title: p.title,
    summary: p.summary,
    description: p.description,
    color: p.color,
    image_url: p.image_url,
    status: p.status,
    price: current ? centsToInput(p.price_cents) : "",
    compare_at: current ? centsToInput(p.compare_at_cents) : "",
    category_ids: p.category_ids,
    sizes: p.variants.map((v) => newRow({ size: v.size, sku: v.sku, stock: String(v.stock), was: v.stock, image_id: v.image_id })),
    weight: weightToInput(p.weight_g, p.weight_unit),
    weight_unit: p.weight_unit,
    length: dimToInput(p.length_mm, p.dim_unit),
    width: dimToInput(p.width_mm, p.dim_unit),
    height: dimToInput(p.height_mm, p.dim_unit),
    dim_unit: p.dim_unit,
    free_shipping: p.free_shipping,
  };
}

const emptyDraft = (): Draft => ({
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
  weight: "",
  weight_unit: "oz",
  length: "",
  width: "",
  height: "",
  dim_unit: "mm",
  free_shipping: false,
});

/** Client-side checks for what the browser can tell; the server re-checks everything. */
function toInput(d: Draft, currency: Currency, updatedAt?: string): { input?: AdminProductInput; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const price = parseMoney(d.price);
  if (Number.isNaN(price)) errors.price_cents = "Enter a price like 48 or 48.50.";
  const compare = d.compare_at.trim() ? parseMoney(d.compare_at) : null;
  if (compare !== null && Number.isNaN(compare)) errors.compare_at_cents = "Enter a price like 60, or leave empty.";
  const variants = d.sizes.map((r, i) => {
    const stock = Number(r.stock);
    if (!/^\d+$/.test(r.stock.trim())) errors[`variants.${i}.stock`] = "Enter a whole number.";
    return { size: r.size.trim(), sku: r.sku.trim(), stock, ...(r.was !== undefined ? { stock_was: r.was } : {}), image_id: r.image_id };
  });
  const weight = parseWeight(d.weight, d.weight_unit);
  if (Number.isNaN(weight)) errors.weight_g = "Enter a number above 0, or leave empty.";
  const dims = { length_mm: parseDim(d.length, d.dim_unit), width_mm: parseDim(d.width, d.dim_unit), height_mm: parseDim(d.height, d.dim_unit) };
  for (const [k, v] of Object.entries(dims)) if (Number.isNaN(v)) errors[k] = "Enter a number above 0, or leave empty.";
  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    input: {
      title: d.title.trim(),
      summary: d.summary.trim(),
      description: d.description.trim(),
      color: d.color.trim(),
      image_url: d.image_url.trim(),
      status: d.status,
      price_cents: price,
      compare_at_cents: compare,
      currency,
      category_ids: d.category_ids,
      variants,
      weight_g: weight,
      ...dims,
      weight_unit: d.weight_unit,
      dim_unit: d.dim_unit,
      free_shipping: d.free_shipping,
      ...(updatedAt ? { updated_at: updatedAt } : {}),
    },
  };
}

export function ProductFormView({ productId }: { productId?: string }) {
  const vendor = useVendor();
  const links = useVendorLinks();
  const router = useRouter();
  const onUnauthorized = useOnUnauthorized();
  const qc = useQueryClient();
  // Product lists, counts and category counts change with every save.
  const refreshLists = () => qc.invalidateQueries({ queryKey: adminKeys.all });
  const [categories, setCategories] = useState<AdminCategory[]>([]);
  const [loaded, setLoaded] = useState<AdminProductForm | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [images, setImages] = useState<AdminProductImage[]>([]);
  const [failure, setFailure] = useState<{ text: string; reload?: boolean } | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  // What the price fields are labelled with, and what a save sends.
  const [currency, setCurrency] = useState(vendor.currency);

  const load = useCallback(async () => {
    try {
      const [cats, v, p] = await Promise.all([
        adminApi.categories(),
        // Read again: the currency may have been switched since the admin was opened.
        adminApi.vendor(vendor.id),
        productId ? adminApi.product(vendor.id, productId) : Promise.resolve(null),
      ]);
      setCategories(cats);
      setCurrency(v.currency);
      setLoaded(p);
      setImages(p?.images ?? []);
      // Reloading a new product keeps what was typed, except prices: they may be in the old currency.
      setDraft((d) => (p ? toDraft(p, v.currency) : d ? { ...d, price: "", compare_at: "" } : emptyDraft()));
      setErrors({});
      setFailure(null);
    } catch (err) {
      if (!onUnauthorized(err)) setFailure({ text: errorMessage(err) });
    }
  }, [vendor.id, productId, onUnauthorized]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading data on mount
    load();
  }, [load]);

  if (!draft) {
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
    const { input, errors: local } = toInput(draft, currency, loaded?.updated_at);
    setErrors(local);
    setFailure(null);
    if (!input) {
      setFailure({ text: "Please fix the highlighted fields." });
      return;
    }
    setBusy(true);
    try {
      if (loaded) {
        const p = await adminApi.updateProduct(vendor.id, loaded.id, input);
        setLoaded(p);
        setDraft(toDraft(p, currency));
        setSaved(true);
        void refreshLists();
      } else {
        const p = await adminApi.createProduct(vendor.id, input);
        void refreshLists();
        router.replace(links.product(p.id));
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
      await adminApi.archiveProduct(vendor.id, loaded.id);
      void refreshLists();
      await load();
    } catch (err) {
      if (!onUnauthorized(err)) setFailure({ text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const err = (k: string) => errors[k];
  /** The old amount in its own currency, when the vendor has switched since it was typed. */
  const was = (cents: number | null | undefined) => (loaded && loaded.currency !== currency && cents != null ? `Was ${money(cents, loaded.currency)}.` : null);
  const wasPrice = was(loaded?.price_cents);
  const wasCompareAt = was(loaded?.compare_at_cents);
  const sign = { USD: "$", NPR: "Rs" }[currency];
  const parents = categories.filter((c) => !c.parent_id);
  const childrenOf = (id: string) => categories.filter((c) => c.parent_id === id);

  return (
    <>
      <AdminHeader title={loaded ? loaded.title : "New product"}>
        <Link href={links.products} className={cls.btnSecondary}>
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
              <div>
                <p className={cls.label}>Vendor</p>
                <p className={`${cls.input} flex items-center bg-surface-container-low text-on-surface-variant`}>{vendor.name}</p>
              </div>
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
              {images.length > 0 ? (
                <>
                  <div className="hidden sm:grid grid-cols-[1fr_1.2fr_90px_minmax(90px,1fr)_40px] gap-3 font-body text-label-md font-semibold text-on-surface-variant">
                    <span>Size</span>
                    <span>SKU</span>
                    <span>Stock</span>
                    <span>Image</span>
                    <span className="sr-only">Remove</span>
                  </div>
                  {draft.sizes.map((r, i) => (
                    <fieldset key={r.key} className="grid grid-cols-2 sm:grid-cols-[1fr_1.2fr_90px_minmax(90px,1fr)_40px] gap-3 items-start border-b sm:border-0 border-outline-variant pb-3 sm:pb-0">
                      <legend className="sr-only">Size {i + 1}</legend>
                      <RowInput label="Size" id={`size-${r.key}`} value={r.size} onChange={(v) => setRow(r.key, { size: v })} error={err(`variants.${i}.size`)} placeholder="M" />
                      <RowInput label="SKU" id={`sku-${r.key}`} value={r.sku} onChange={(v) => setRow(r.key, { sku: v.toUpperCase() })} error={err(`variants.${i}.sku`)} placeholder="KL-TEE-M" />
                      <RowInput label="Stock" id={`stock-${r.key}`} value={r.stock} onChange={(v) => setRow(r.key, { stock: v })} error={err(`variants.${i}.stock`)} inputMode="numeric" />
                      <div className="min-w-0">
                        <label htmlFor={`img-${r.key}`} className="sm:sr-only block mb-1 font-body text-label-md font-semibold">Image</label>
                        <select id={`img-${r.key}`} value={r.image_id ?? ""} onChange={(e) => setRow(r.key, { image_id: e.target.value || null })} className={cls.input}>
                          <option value="">Primary</option>
                          {images.map((img) => (
                            <option key={img.id} value={img.id}>#{img.position + 1}</option>
                          ))}
                        </select>
                      </div>
                      <button type="button" onClick={() => set("sizes")(draft.sizes.filter((x) => x.key !== r.key))} disabled={draft.sizes.length === 1} aria-label={`Remove size ${r.size || i + 1}`} className="size-10 sm:size-12 grid place-items-center rounded-lg text-on-surface-variant hover:bg-surface-container-low disabled:opacity-40">
                        <Trash2 className="size-[18px]" aria-hidden="true" />
                      </button>
                    </fieldset>
                  ))}
                </>
              ) : (
                <>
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
                      <RowInput label="Stock" id={`stock-${r.key}`} value={r.stock} onChange={(v) => setRow(r.key, { stock: v })} error={err(`variants.${i}.stock`)} inputMode="numeric" />
                      <button type="button" onClick={() => set("sizes")(draft.sizes.filter((x) => x.key !== r.key))} disabled={draft.sizes.length === 1} aria-label={`Remove size ${r.size || i + 1}`} className="size-10 sm:size-12 grid place-items-center rounded-lg text-on-surface-variant hover:bg-surface-container-low disabled:opacity-40">
                        <Trash2 className="size-[18px]" aria-hidden="true" />
                      </button>
                    </fieldset>
                  ))}
                </>
              )}
            </div>
          </section>

          <section className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`} aria-labelledby="shipping-h">
            <div>
              <h2 id="shipping-h" className="text-title-lg font-semibold">
                Shipping <span className="font-normal text-on-surface-variant text-body-md">(optional)</span>
              </h2>
              <p className="font-body text-body-sm text-on-surface-variant">
                Used for UPS rates. Without weight or size, the product ships as the standard package.
              </p>
            </div>
            <label className="flex items-center gap-2 font-body text-body-md">
              <input type="checkbox" className="size-5 accent-primary" checked={draft.free_shipping}
                onChange={(e) => set("free_shipping")(e.target.checked)} />
              Free shipping
            </label>
            <div className="grid grid-cols-[1fr_110px] gap-3 items-start max-w-sm">
              <TextField id="weight" label="Weight" inputMode="decimal" value={draft.weight} onChange={set("weight")} error={err("weight_g")} />
              <SelectField id="weight_unit" label="Unit" value={draft.weight_unit} onChange={(v) => set("weight_unit")(v as WeightUnit)} error={err("weight_unit")}>
                <option value="oz">oz</option>
                <option value="kg">kg</option>
              </SelectField>
            </div>
            <fieldset className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_1fr_110px] gap-3 items-start">
              <legend className="sr-only">Package size</legend>
              <TextField id="length" label="Length" inputMode="decimal" value={draft.length} onChange={set("length")} error={err("length_mm")} />
              <TextField id="width" label="Width" inputMode="decimal" value={draft.width} onChange={set("width")} error={err("width_mm")} />
              <TextField id="height" label="Height" inputMode="decimal" value={draft.height} onChange={set("height")} error={err("height_mm")} />
              <SelectField id="dim_unit" label="Unit" value={draft.dim_unit} onChange={(v) => set("dim_unit")(v as DimUnit)} error={err("dim_unit")}>
                <option value="mm">mm</option>
                <option value="cm">cm</option>
              </SelectField>
            </fieldset>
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
            <TextField
              id="price"
              label={`Price (${currency})`}
              inputMode="decimal"
              value={draft.price}
              onChange={set("price")}
              error={err("price_cents")}
              placeholder="48.00"
              hint={wasPrice ? `${wasPrice} Enter the price in ${sign}.` : undefined}
            />
            <TextField
              id="compare_at"
              label="Compare-at price"
              optional
              inputMode="decimal"
              value={draft.compare_at}
              onChange={set("compare_at")}
              error={err("compare_at_cents")}
              hint={wasCompareAt ? `${wasCompareAt} Enter it in ${sign}, or leave it empty.` : "Shown struck through when higher than the price."}
            />
            {loaded ? (
              <ImageManager vendorId={vendor.id} productId={loaded.id} images={images} setImages={setImages} onError={(t) => setFailure({ text: t })} />
            ) : (
              <TextField
                id="image_url"
                label="Image URL"
                value={draft.image_url}
                onChange={set("image_url")}
                error={err("image_url")}
                placeholder="/products/tee.jpg or https://…"
                hint="Save the product first to upload images."
              />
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
            <button type="submit" className={cls.btnPrimary} disabled={busy}>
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

const ACCEPT = "image/jpeg,image/png,image/webp,image/avif";
const MAX_FILE_MB = 4;

function ImageManager({
  vendorId,
  productId,
  images,
  setImages,
  onError,
}: {
  vendorId: string;
  productId: string;
  images: AdminProductImage[];
  setImages: (imgs: AdminProductImage[]) => void;
  onError: (msg: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  async function handleFiles(files: FileList | null) {
    if (!files?.length) return;
    const valid: File[] = [];
    for (const f of Array.from(files)) {
      if (f.size > MAX_FILE_MB * 1024 * 1024) { onError(`${f.name} exceeds ${MAX_FILE_MB} MB.`); return; }
      valid.push(f);
    }
    setUploading(true);
    try {
      // One request per file: Vercel refuses request bodies over about 4.4 MB.
      for (const f of valid) setImages((await adminApi.uploadImages(vendorId, productId, [f])).images);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function remove(imageId: string) {
    try {
      const res = await adminApi.deleteImage(vendorId, productId, imageId);
      setImages(res.images);
    } catch (err) {
      onError(errorMessage(err));
    }
  }

  async function move(idx: number, dir: -1 | 1) {
    const ids = images.map((i) => i.id);
    const target = idx + dir;
    if (target < 0 || target >= ids.length) return;
    [ids[idx], ids[target]] = [ids[target], ids[idx]];
    try {
      const res = await adminApi.reorderImages(vendorId, productId, ids);
      setImages(res.images);
    } catch (err) {
      onError(errorMessage(err));
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className={cls.label}>Product images</p>
      {images.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {images.map((img, idx) => (
            <div key={img.id} className="relative group aspect-square rounded-lg overflow-hidden bg-surface-container-low border border-outline-variant">
              <Image src={img.url} unoptimized={isRemote(img.url)} alt={`Image ${idx + 1}`} fill sizes="120px" className="object-cover" />
              {idx === 0 && (
                <span className="absolute top-1 left-1 bg-primary text-on-primary text-[10px] font-semibold px-1.5 py-0.5 rounded">Primary</span>
              )}
              <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center gap-1 opacity-0 group-hover:opacity-100">
                {idx > 0 && (
                  <button type="button" onClick={() => move(idx, -1)} className="size-7 rounded-full bg-white/90 grid place-items-center" aria-label="Move left">
                    <ChevronUp className="size-4 -rotate-90" />
                  </button>
                )}
                {idx < images.length - 1 && (
                  <button type="button" onClick={() => move(idx, 1)} className="size-7 rounded-full bg-white/90 grid place-items-center" aria-label="Move right">
                    <ChevronDown className="size-4 -rotate-90" />
                  </button>
                )}
                <button type="button" onClick={() => remove(img.id)} className="size-7 rounded-full bg-error/90 text-on-error grid place-items-center" aria-label="Delete image">
                  <X className="size-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      <input ref={fileRef} type="file" accept={ACCEPT} multiple onChange={(e) => handleFiles(e.target.files)} className="sr-only" id="img-upload" />
      <label htmlFor="img-upload" className={`${cls.btnSecondary} cursor-pointer ${uploading ? "opacity-50 pointer-events-none" : ""}`}>
        <ImagePlus className="size-[18px]" aria-hidden="true" />
        {uploading ? "Uploading…" : "Upload images"}
      </label>
      <p className="font-body text-body-sm text-on-surface-variant">JPEG, PNG, WebP or AVIF. Max {MAX_FILE_MB} MB each, up to 10 images.</p>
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
