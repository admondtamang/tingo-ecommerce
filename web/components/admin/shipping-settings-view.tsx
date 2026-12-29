"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { adminApi, errorMessage } from "@/lib/api";
import type { CarrierSettings, CarrierSettingsInput, StandardPackage } from "@/lib/types";
import { dimToInput, parseDim, parseWeight, weightToInput } from "@/lib/units";
import { FieldNote, TextField, apiFailure, type FieldErrors } from "../form";
import { Notice, cls } from "../ui";
import { AdminHeader } from "./admin-shell";
import { adminKeys } from "./query-keys";

const upsKey = adminKeys.platform("carrier", { carrier: "ups" });

/** Super admin: the store's UPS credentials, and the package UPS rates use for products without weight or size (in oz and cm). */
export function ShippingSettingsView() {
  const ups = useQuery({ queryKey: upsKey, queryFn: () => adminApi.platform.carrierSettings("ups") });
  const query = useQuery({ queryKey: adminKeys.platform("shipping"), queryFn: adminApi.platform.standardPackage });
  return (
    <>
      <AdminHeader title="Shipping" />
      <div className="p-4 md:p-8 flex flex-col gap-6 max-w-[720px]">
        {ups.error && <Notice>{errorMessage(ups.error)}</Notice>}
        {ups.data ? <UPSForm settings={ups.data} /> : !ups.error && <div className="h-96 rounded-xl bg-surface-container animate-pulse" />}
        {query.error && <Notice>{errorMessage(query.error)}</Notice>}
        {query.data ? <StandardPackageForm key={JSON.stringify(query.data)} initial={query.data} /> : !query.error && (
          <div className="h-64 rounded-xl bg-surface-container animate-pulse" />
        )}
      </div>
    </>
  );
}

const environments = [
  { id: "production", name: "Live" },
  { id: "test", name: "Test" },
] as const;

/** What the form starts with: the saved credentials without the secret, or empty fields for the live environment. */
const upsDraft = (s: CarrierSettings): CarrierSettingsInput => ({
  client_id: s.client_id,
  client_secret: "",
  account_number: s.account_number,
  environment: s.client_id ? s.environment : "production",
});

function UPSForm({ settings }: { settings: CarrierSettings }) {
  const qc = useQueryClient();
  const [d, setD] = useState(() => upsDraft(settings));
  const set = (k: keyof CarrierSettingsInput) => (v: string) => setD((x) => ({ ...x, [k]: v }));
  const change = useMutation({
    mutationFn: (action: "save" | "turn off") =>
      action === "save" ? adminApi.platform.updateCarrierSettings("ups", d) : adminApi.platform.turnOffCarrier("ups"),
    onSuccess: (s) => {
      qc.setQueryData(upsKey, s);
      setD(upsDraft(s));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: upsKey }),
  });
  const errors = change.error ? apiFailure(change.error).fields : {};

  function turnOff() {
    if (!confirm("Turn off UPS and delete the saved credentials? To turn it on again, you have to type them in again.")) return;
    change.mutate("turn off");
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        change.mutate("save");
      }}
      noValidate
      className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`}
      aria-labelledby="ups-h"
    >
      <div>
        <h2 id="ups-h" className="text-title-lg font-semibold">
          UPS
        </h2>
        <p className="font-body text-body-sm text-on-surface-variant">
          <strong className="font-semibold text-on-surface">{settings.secret_saved ? "UPS is on." : "UPS is off."}</strong> With it on, vendors that ship with UPS get live UPS
          Ground prices at checkout.
        </p>
      </div>
      {!settings.can_save && <Notice tone="info">The server has no SETTINGS_KEY, so credentials can&apos;t be saved yet.</Notice>}
      <TextField id="ups_client_id" label="Client ID" autoComplete="off" spellCheck={false} value={d.client_id} onChange={set("client_id")} error={errors.client_id} />
      <TextField
        id="ups_client_secret"
        label="Client secret"
        type="password"
        autoComplete="new-password"
        value={d.client_secret}
        onChange={set("client_secret")}
        error={errors.client_secret}
        hint={settings.secret_saved ? "Leave empty to keep the saved one." : undefined}
      />
      <TextField
        id="ups_account_number"
        label="Account number"
        autoComplete="off"
        spellCheck={false}
        value={d.account_number}
        onChange={set("account_number")}
        error={errors.account_number}
        className="max-w-xs"
      />
      <fieldset aria-describedby={errors.environment ? "ups_environment-err" : undefined}>
        <legend className={cls.label}>Environment</legend>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          {environments.map((e) => (
            <label key={e.id} className="flex items-center gap-2 font-body text-body-md">
              <input
                type="radio"
                name="ups_environment"
                value={e.id}
                checked={d.environment === e.id}
                onChange={() => set("environment")(e.id)}
                className="size-5 accent-primary"
              />
              {e.name}
            </label>
          ))}
        </div>
        <FieldNote id="ups_environment" error={errors.environment} />
      </fieldset>
      {/* The server's own message, not apiFailure's: it carries what UPS said. */}
      {change.error && <Notice>{errorMessage(change.error)}</Notice>}
      {change.isSuccess && (
        <Notice tone="info">
          {change.variables === "save" ? "UPS accepted the credentials. They are in use now." : "UPS is off. The saved credentials were deleted."}
        </Notice>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={`${cls.btnPrimary} px-6`} disabled={change.isPending || !settings.can_save}>
          {change.isPending && change.variables === "save" ? "Checking with UPS…" : "Check and save"}
        </button>
        {settings.secret_saved && (
          <button type="button" className={cls.btnSecondary} onClick={turnOff} disabled={change.isPending}>
            Turn off UPS
          </button>
        )}
      </div>
    </form>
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
