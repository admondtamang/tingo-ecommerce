"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ds/button";
import { RadioGroup } from "@/components/ds/choice";
import { useConfirm } from "@/components/ds/dialog";
import { TextField } from "@/components/ds/field";
import { FormSection, FormSections } from "@/components/ds/form-section";
import { InlineAlert } from "@/components/ds/inline-alert";
import { Skeleton } from "@/components/ds/spinner";
import { adminApi, errorMessage } from "@/lib/api";
import { apiFailure, focusInvalid, type FieldErrors } from "@/lib/form";
import type { CarrierSettings, CarrierSettingsInput, StandardPackage } from "@/lib/types";
import { dimToInput, parseDim, parseWeight, weightToInput } from "@/lib/units";
import { AdminHeader } from "./admin-shell";
import { AdminPage } from "./common";
import { adminKeys } from "./query-keys";

const upsKey = adminKeys.platform("carrier", { carrier: "ups" });

/** Super admin: the store's UPS credentials, and the package UPS rates use for products without weight or size (in oz and cm). */
export function ShippingSettingsView() {
  const ups = useQuery({ queryKey: upsKey, queryFn: () => adminApi.platform.carrierSettings("ups") });
  const query = useQuery({ queryKey: adminKeys.platform("shipping"), queryFn: adminApi.platform.standardPackage });
  return (
    <>
      <AdminHeader title="Shipping" />
      <AdminPage narrow>
        <FormSections>
          {ups.error && <InlineAlert tone="error" live>{errorMessage(ups.error)}</InlineAlert>}
          {ups.data ? <UPSForm settings={ups.data} /> : !ups.error && <Skeleton className="h-96" />}
          {query.error && <InlineAlert tone="error" live>{errorMessage(query.error)}</InlineAlert>}
          {query.data ? <StandardPackageForm initial={query.data} /> : !query.error && <Skeleton className="h-64" />}
        </FormSections>
      </AdminPage>
    </>
  );
}

const environments: { value: CarrierSettings["environment"]; label: string }[] = [
  { value: "production", label: "Live" },
  { value: "test", label: "Test" },
];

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
  const pending = change.isPending ? change.variables : null;
  const [ask, question] = useConfirm();
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (change.error && form.current) focusInvalid(form.current);
  }, [change.error]);

  async function turnOff() {
    const text = "The saved credentials are deleted. To turn it on again, you have to type them in again.";
    if (await ask({ title: "Turn off UPS?", text, action: "Turn off UPS", destructive: true })) change.mutate("turn off");
  }

  return (
    <form
      ref={form}
      onSubmit={(e) => {
        e.preventDefault();
        change.mutate("save");
      }}
      noValidate
    >
      <FormSection
        title="UPS"
        description={
          <>
            <strong className="font-semibold text-heading">{settings.secret_saved ? "UPS is on." : "UPS is off."}</strong> With it on, vendors that ship with UPS get live UPS
            Ground prices at checkout.
          </>
        }
      >
        {!settings.can_save && <InlineAlert>The server has no SETTINGS_KEY, so credentials can&apos;t be saved yet.</InlineAlert>}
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
        <TextField id="ups_account_number" label="Account number" autoComplete="off" spellCheck={false} value={d.account_number} onChange={set("account_number")} error={errors.account_number} />
        <RadioGroup id="ups_environment" label="Environment" inline value={d.environment} onChange={set("environment")} options={environments} error={errors.environment} />
        {/* The server's own message, not apiFailure's: it carries what UPS said. */}
        {change.error && <InlineAlert tone="error" live>{errorMessage(change.error)}</InlineAlert>}
        {change.isSuccess && (
          <InlineAlert tone="success" live>
            {change.variables === "save" ? "UPS accepted the credentials. They are in use now." : "UPS is off. The saved credentials were deleted."}
          </InlineAlert>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {pending === "save" && <span role="status" className="text-muted">Checking with UPS…</span>}
          {settings.secret_saved && <Button variant="secondary" onClick={turnOff} pending={pending === "turn off"} disabled={change.isPending}>Turn off UPS</Button>}
          <Button type="submit" pending={pending === "save"} disabled={change.isPending || !settings.can_save}>Check and save</Button>
        </div>
      </FormSection>
      {question}
    </form>
  );
}

const packageDraft = (p: StandardPackage) => ({
  weight: weightToInput(p.standard_weight_g, "oz"),
  length: dimToInput(p.standard_length_mm, "cm"),
  width: dimToInput(p.standard_width_mm, "cm"),
  height: dimToInput(p.standard_height_mm, "cm"),
});

function StandardPackageForm({ initial }: { initial: StandardPackage }) {
  const qc = useQueryClient();
  const [d, setD] = useState(() => packageDraft(initial));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [note, setNote] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof d) => (v: string) => setD((x) => ({ ...x, [k]: v }));

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const p = {
      standard_weight_g: parseWeight(d.weight, "oz"),
      standard_length_mm: parseDim(d.length, "cm"),
      standard_width_mm: parseDim(d.width, "cm"),
      standard_height_mm: parseDim(d.height, "cm"),
    };
    const local: FieldErrors = {};
    for (const [k, v] of Object.entries(p)) if (v === null || Number.isNaN(v)) local[k] = "Enter a number above 0.";
    setErrors(local);
    if (Object.keys(local).length) return focusInvalid(form);
    setBusy(true);
    setNote(null);
    try {
      setD(packageDraft(await adminApi.platform.updateStandardPackage(p as StandardPackage)));
      setNote({ tone: "success", text: "Saved. New UPS quotes use this package." });
      void qc.invalidateQueries({ queryKey: adminKeys.platform("shipping") });
    } catch (err) {
      const f = apiFailure(err);
      setErrors(f.fields);
      setNote({ tone: "error", text: f.message });
      focusInvalid(form);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <FormSection title="Standard package" description="UPS rates use this for products without weight or size; checkout tells the customer standard rates were used.">
        <TextField id="std_weight" label="Weight (oz)" inputMode="decimal" value={d.weight} onChange={set("weight")} error={errors.standard_weight_g} />
        <div role="group" aria-label="Size in cm" className="grid grid-cols-3 gap-3">
          <TextField id="std_length" label="Length (cm)" inputMode="decimal" value={d.length} onChange={set("length")} error={errors.standard_length_mm} />
          <TextField id="std_width" label="Width (cm)" inputMode="decimal" value={d.width} onChange={set("width")} error={errors.standard_width_mm} />
          <TextField id="std_height" label="Height (cm)" inputMode="decimal" value={d.height} onChange={set("height")} error={errors.standard_height_mm} />
        </div>
        {note && <InlineAlert tone={note.tone} live>{note.text}</InlineAlert>}
        <Button type="submit" className="self-end" pending={busy}>Save package</Button>
      </FormSection>
    </form>
  );
}
