"use client";

import { useId } from "react";
import type { FieldErrors } from "@/lib/form";
import type { AdminProductImage } from "@/lib/types";
import { Button, IconButton } from "../ds/button";
import { cx } from "../ds/cx";
import { TextField } from "../ds/field";
import { Add, Trash } from "../ds/icons";
import { InlineAlert } from "../ds/inline-alert";
import { SelectField } from "../ds/select";

export interface SizeRow {
  key: string;
  size: string;
  sku: string;
  stock: string;
  /** Stock the form loaded for an existing size: the server applies (stock - was). */
  was?: number;
  image_id: string | null;
}

let rowSeq = 0;
export const newRow = (r: Partial<SizeRow> = {}): SizeRow => ({ key: `r${++rowSeq}`, size: "", sku: "", stock: "0", image_id: null, ...r });

const MAX_SIZES = 20;
const PRIMARY = "primary"; // Select has no "" option: that is its "nothing chosen"

// Rows like a table's where the form is wide enough (as FormSection measures it), a small group of labelled fields where it is not.
const row = "grid gap-3 @min-[35rem]:gap-x-2";
const wide = "@min-[35rem]:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_7rem_2rem]";
const wideWithImage = "@min-[35rem]:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_6rem_minmax(0,1fr)_2rem]";
/** The column heading says it there, so the field's own label is only read out. */
const cell = "@min-[35rem]:[&>span:first-child]:sr-only";

/** A product's sizes with their SKU and stock, and the photo each one shows once there are photos. */
export function ProductSizes({ sizes, images, errors, onChange }: { sizes: SizeRow[]; images: AdminProductImage[]; errors: FieldErrors; onChange: (sizes: SizeRow[]) => void }) {
  const addId = useId();
  const hasImages = images.length > 0;
  const columns = hasImages ? wideWithImage : wide;
  const setRow = (key: string, patch: Partial<SizeRow>) => onChange(sizes.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  return (
    <div className="flex flex-col items-start gap-4">
      {errors.variants && <InlineAlert tone="error" live className="w-full">{errors.variants}</InlineAlert>}
      <div className="w-full">
        <div aria-hidden="true" className={cx(row, columns, "border-b-2 border-divider pb-2 text-caption-1 uppercase text-placeholder @max-[35rem]:hidden")}>
          <span>Size</span>
          <span>SKU</span>
          <span>Stock</span>
          {hasImages && <span>Image</span>}
        </div>
        <ul>
          {sizes.map((r, i) => {
            const label = (name: string) => (
              <>
                {name} <span className="sr-only">row {i + 1}</span>
              </>
            );
            const error = (field: string) => errors[`variants.${i}.${field}`];
            return (
              <li key={r.key} className={cx(row, columns, "relative grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2rem] items-start border-b border-divider py-3")}>
                <TextField id={`size-${r.key}`} label={label("Size")} value={r.size} onChange={(v) => setRow(r.key, { size: v })} error={error("size")} placeholder="M" className={cell} />
                <TextField id={`sku-${r.key}`} label={label("SKU")} value={r.sku} onChange={(v) => setRow(r.key, { sku: v.toUpperCase() })} error={error("sku")} placeholder="KL-TEE-M" className={cell} />
                <TextField id={`stock-${r.key}`} label={label("Stock")} inputMode="numeric" value={r.stock} onChange={(v) => setRow(r.key, { stock: v })} error={error("stock")} className={cell} />
                {hasImages && (
                  <SelectField
                    id={`img-${r.key}`}
                    label={label("Image")}
                    value={images.find((img) => img.id === r.image_id)?.id ?? PRIMARY}
                    onChange={(v) => setRow(r.key, { image_id: v === PRIMARY ? null : v })}
                    options={[{ value: PRIMARY, label: "Primary" }, ...images.map((img) => ({ value: img.id, label: `#${img.position + 1}` }))]}
                    className={cell}
                  />
                )}
                <IconButton
                  label={`Remove size ${r.size || i + 1}`}
                  icon={Trash}
                  danger
                  disabled={sizes.length === 1}
                  onClick={() => {
                    onChange(sizes.filter((x) => x.key !== r.key));
                    // The button goes away with its row: keep the keyboard's place.
                    document.getElementById(addId)?.focus({ preventScroll: true });
                  }}
                  // Beside the first two fields on phones, last in the row otherwise.
                  className="col-start-3 row-start-1 mt-6.5 @min-[35rem]:col-start-auto @min-[35rem]:row-start-auto @min-[35rem]:mt-0.5"
                />
              </li>
            );
          })}
        </ul>
      </div>
      <Button id={addId} variant="secondary" size="sm" icon={Add} onClick={() => onChange([...sizes, newRow()])} disabled={sizes.length >= MAX_SIZES}>
        Add size
      </Button>
    </div>
  );
}
