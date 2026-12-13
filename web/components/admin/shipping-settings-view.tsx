"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { adminApi, errorMessage } from "@/lib/api";
import type { StandardPackage } from "@/lib/types";
import { dimToInput, parseDim, parseWeight, weightToInput } from "@/lib/units";
import { TextField, apiFailure, type FieldErrors } from "../form";
import { Notice, cls } from "../ui";
import { AdminHeader } from "./admin-shell";
import { adminKeys } from "./query-keys";

/** Super admin: the package UPS rates use for products without weight or size. Shown in oz and cm. */
export function ShippingSettingsView() {
  const query = useQuery({ queryKey: adminKeys.platform("shipping"), queryFn: adminApi.platform.standardPackage });
  return (
    <>
      <AdminHeader title="Shipping" />
      <div className="p-4 md:p-8 max-w-[720px]">
        {query.error && <Notice>{errorMessage(query.error)}</Notice>}
        {query.data ? <StandardPackageForm key={JSON.stringify(query.data)} initial={query.data} /> : !query.error && (
          <div className="h-64 rounded-xl bg-surface-container animate-pulse" />
        )}
      </div>
    </>
  );
}

function StandardPackageForm({ initial }: { initial: StandardPackage }) {
  const qc = useQueryClient();
  const [d, setD] = useState({
    weight: weightToInput(initial.standard_weight_g, "oz"),
    length: dimToInput(initial.standard_length_mm, "cm"),
    width: dimToInput(initial.standard_width_mm, "cm"),
    height: dimToInput(initial.standard_height_mm, "cm"),
  });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [note, setNote] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof d) => (v: string) => setD((x) => ({ ...x, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const p = {
      standard_weight_g: parseWeight(d.weight, "oz"),
      standard_length_mm: parseDim(d.length, "cm"),
      standard_width_mm: parseDim(d.width, "cm"),
      standard_height_mm: parseDim(d.height, "cm"),
    };
    const local: FieldErrors = {};
    for (const [k, v] of Object.entries(p)) if (v === null || Number.isNaN(v)) local[k] = "Enter a number above 0.";
    setErrors(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    setNote(null);
    try {
      await adminApi.platform.updateStandardPackage(p as StandardPackage);
      setNote({ tone: "info", text: "Saved. New UPS quotes use this package." });
      void qc.invalidateQueries({ queryKey: adminKeys.platform("shipping") });
    } catch (err) {
      const f = apiFailure(err);
      setErrors(f.fields);
      setNote({ tone: "error", text: f.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`}>
      <div>
        <h2 className="text-title-lg font-semibold">Standard package</h2>
        <p className="font-body text-body-sm text-on-surface-variant">
          UPS rates use this for products without weight or size; checkout tells the customer standard rates were used.
        </p>
      </div>
      <TextField id="std_weight" label="Weight (oz)" inputMode="decimal" value={d.weight} onChange={set("weight")} error={errors.standard_weight_g} className="max-w-xs" />
      <fieldset className="grid grid-cols-3 gap-3">
        <legend className="sr-only">Size in cm</legend>
        <TextField id="std_length" label="Length (cm)" inputMode="decimal" value={d.length} onChange={set("length")} error={errors.standard_length_mm} />
        <TextField id="std_width" label="Width (cm)" inputMode="decimal" value={d.width} onChange={set("width")} error={errors.standard_width_mm} />
        <TextField id="std_height" label="Height (cm)" inputMode="decimal" value={d.height} onChange={set("height")} error={errors.standard_height_mm} />
      </fieldset>
      {note && <Notice tone={note.tone}>{note.text}</Notice>}
      <button type="submit" className={`${cls.btnPrimary} self-start px-6`} disabled={busy}>
        {busy ? "Saving…" : "Save"}
      </button>
    </form>
  );
}
