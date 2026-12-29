"use client";

import { useRouter } from "next/navigation";
import { use, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiRequestError, adminApi, errorMessage } from "@/lib/api";
import { afterRender, apiFailure, centsToInput, parseMoney, type FieldErrors } from "@/lib/form";
import { money } from "@/lib/format";
import type { AdminCategory, AdminProductForm, AdminProductImage, AdminProductInput, Currency, DimUnit, ProductStatus, WeightUnit } from "@/lib/types";
import { dimToInput, parseDim, parseWeight, weightToInput } from "@/lib/units";
import { Button } from "../ds/button";
import { Checkbox } from "../ds/choice";
import { useConfirm } from "../ds/dialog";
import { DropdownMenu } from "../ds/dropdown-menu";
import { TextArea, TextField } from "../ds/field";
import { FormSection, FormSections } from "../ds/form-section";
import { ArchiveBox, ExportSquare, TickCircle } from "../ds/icons";
import { InlineAlert, alertAction } from "../ds/inline-alert";
import { SelectField } from "../ds/select";
import { Skeleton } from "../ds/spinner";
import { AdminHeader, useOnUnauthorized, useVendor, useVendorLinks } from "./admin-shell";
import { AdminPage } from "./common";
import { ProductImages } from "./product-images";
import { ProductSizes, newRow, type SizeRow } from "./product-sizes";
import { adminKeys } from "./query-keys";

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
  const formRef = useRef<HTMLFormElement>(null);
  // Next keeps the last pages hidden in the document: a fixed id could make Save submit another page's form.
  const formId = useId();
  const [ask, question] = useConfirm();
  const crumbs = useMemo(() => [{ href: links.products, label: links.products.startsWith("/admin/platform") ? "All products" : "Products" }], [links.products]);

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
        <AdminHeader title={productId ? "Edit product" : "New product"} crumbs={crumbs} />
        <AdminPage narrow>{failure ? <InlineAlert tone="error" live>{failure.text}</InlineAlert> : <Skeleton className="h-96" />}</AdminPage>
      </>
    );
  }

  const set = <K extends keyof Draft>(k: K) => (v: Draft[K]) => {
    setSaved(false);
    setDraft((d) => (d ? { ...d, [k]: v } : d));
  };

  /** Brings what went wrong into view: the first wrong field, or the message on top when it is not about a field. */
  const showProblem = (fields: FieldErrors) =>
    afterRender(() => {
      const find = (selector: string) => formRef.current?.querySelector<HTMLElement>(selector);
      const wrong = Object.keys(fields).length ? find('[aria-invalid="true"], section [role="alert"]') : null;
      if (wrong?.matches("[aria-invalid]")) wrong.focus();
      else (wrong ?? find('[role="alert"]'))?.scrollIntoView({ block: "center" });
    });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const { input, errors: local } = toInput(draft, currency, loaded?.updated_at);
    setErrors(local);
    setFailure(null);
    if (!input) {
      setFailure({ text: "Please fix the highlighted fields." });
      showProblem(local);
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
      showProblem(f.fields);
    } finally {
      setBusy(false);
    }
  }

  async function archive() {
    if (!loaded) return;
    if (!(await ask({ title: `Archive “${loaded.title}”?`, text: "It disappears from the store; past orders keep it.", action: "Archive product", icon: ArchiveBox }))) return;
    setBusy(true);
    try {
      await adminApi.archiveProduct(vendor.id, loaded.id);
      void refreshLists();
      await load();
    } catch (err) {
      if (onUnauthorized(err)) return;
      setFailure({ text: errorMessage(err) });
      showProblem({});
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

  const toggleCategory = (id: string, on: boolean) => set("category_ids")(on ? [...draft.category_ids, id] : draft.category_ids.filter((x) => x !== id));
  const category = (c: AdminCategory) => <Checkbox key={c.id} label={c.name} checked={draft.category_ids.includes(c.id)} onChange={(on) => toggleCategory(c.id, on)} className={c.parent_id ? "ml-6" : undefined} />;

  const saveButton = (
    <>
      <span role="status" className="flex items-center gap-1 text-body">
        {saved && (
          <>
            <TickCircle className="size-5 text-success-strong" aria-hidden="true" />
            Saved
          </>
        )}
      </span>
      <Button type="submit" form={formId} pending={busy}>
        {loaded ? "Save changes" : "Create product"}
      </Button>
    </>
  );

  return (
    <>
      <AdminHeader title={loaded ? loaded.title : "New product"} crumbs={crumbs}>
        {loaded && loaded.status !== "archived" && (
          <DropdownMenu
            label={`More actions for ${loaded.title}`}
            items={loaded.status === "active" ? [{ label: "View on the store", icon: ExportSquare, href: `/products/${loaded.slug}` }] : []}
            danger={[{ label: "Archive product", icon: ArchiveBox, disabled: busy, onSelect: archive }]}
          />
        )}
        <div className="flex items-center gap-2 max-md:hidden">{saveButton}</div>
      </AdminHeader>
      <AdminPage narrow>
        <form id={formId} ref={formRef} onSubmit={save} noValidate className="flex flex-col gap-6">
          {failure && (
            <InlineAlert
              tone="error"
              live
              actions={
                failure.reload && (
                  <Button variant="bare" className={alertAction} onClick={load}>
                    Reload
                  </Button>
                )
              }
            >
              {failure.text}
            </InlineAlert>
          )}
          <FormSections>
            <FormSection title="Details" description="What shoppers read on the product's page.">
              <TextField id="title" label="Title" value={draft.title} onChange={set("title")} error={err("title")} maxLength={120} />
              <TextField id="summary" label="Summary" optional value={draft.summary} onChange={set("summary")} error={err("summary")} maxLength={200} hint="One line, shown on product cards." />
              <TextArea id="description" label="Description" optional value={draft.description} onChange={set("description")} error={err("description")} rows={5} maxLength={5000} />
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField id="color" label="Color" optional value={draft.color} onChange={set("color")} error={err("color")} maxLength={40} />
                <TextField id="vendor" label="Vendor" value={vendor.name} onChange={() => {}} disabled />
              </div>
            </FormSection>

            <FormSection title="Status and price">
              <SelectField
                id="status"
                label="Status"
                value={draft.status}
                onChange={set("status")}
                error={err("status")}
                options={[
                  { value: "draft", label: "Draft (hidden)" },
                  { value: "active", label: "Active (on the store)" },
                  { value: "archived", label: "Archived" },
                ]}
              />
              <div className="grid items-start gap-4 sm:grid-cols-2">
                <TextField
                  id="price"
                  label={`Price (${currency})`}
                  prefix={sign}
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
                  prefix={sign}
                  inputMode="decimal"
                  value={draft.compare_at}
                  onChange={set("compare_at")}
                  error={err("compare_at_cents")}
                  hint={wasCompareAt ? `${wasCompareAt} Enter it in ${sign}, or leave it empty.` : "Shown struck through when higher than the price."}
                />
              </div>
            </FormSection>

            <FormSection title="Images" description={loaded ? "The first one is on product cards. Changes here are saved right away." : undefined}>
              {loaded ? (
                <ProductImages vendorId={vendor.id} productId={loaded.id} images={images} setImages={setImages} error={err("image_url")} />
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
            </FormSection>

            <FormSection
              title="Sizes and stock"
              description="Stock changes are applied as a difference, so units sold while you edit are not lost."
              wide={<ProductSizes sizes={draft.sizes} images={images} errors={errors} onChange={set("sizes")} />}
            />

            <FormSection title="Shipping" description="Optional. Used for UPS rates. Without weight or size, the product ships as the standard package.">
              <Checkbox label="Free shipping" checked={draft.free_shipping} onChange={set("free_shipping")} />
              <div className="grid max-w-sm grid-cols-[minmax(0,1fr)_6rem] items-start gap-3">
                <TextField id="weight" label="Weight" inputMode="decimal" value={draft.weight} onChange={set("weight")} error={err("weight_g")} />
                <SelectField id="weight_unit" label="Unit" value={draft.weight_unit} onChange={set("weight_unit")} error={err("weight_unit")} options={[{ value: "oz", label: "oz" }, { value: "kg", label: "kg" }]} />
              </div>
              <div role="group" aria-label="Package size" className="grid grid-cols-2 items-start gap-3 sm:grid-cols-[repeat(3,minmax(0,1fr))_6rem]">
                <TextField id="length" label="Length" inputMode="decimal" value={draft.length} onChange={set("length")} error={err("length_mm")} />
                <TextField id="width" label="Width" inputMode="decimal" value={draft.width} onChange={set("width")} error={err("width_mm")} />
                <TextField id="height" label="Height" inputMode="decimal" value={draft.height} onChange={set("height")} error={err("height_mm")} />
                <SelectField id="dim_unit" label="Unit" value={draft.dim_unit} onChange={set("dim_unit")} error={err("dim_unit")} options={[{ value: "mm", label: "mm" }, { value: "cm", label: "cm" }]} />
              </div>
            </FormSection>

            <FormSection title="Categories">
              {err("category_ids") && <InlineAlert tone="error" live>{err("category_ids")}</InlineAlert>}
              <div className="flex flex-col items-start gap-2">{parents.flatMap((p) => [category(p), ...childrenOf(p.id).map(category)])}</div>
            </FormSection>
          </FormSections>
          {/* On phones the header scrolls away, so Save is at the end of the form. */}
          <div className="flex items-center justify-end gap-3 md:hidden">{saveButton}</div>
        </form>
      </AdminPage>
      {question}
    </>
  );
}

export function ProductEditView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  // key: a different product starts from a fresh form.
  return <ProductFormView key={id} productId={id} />;
}
