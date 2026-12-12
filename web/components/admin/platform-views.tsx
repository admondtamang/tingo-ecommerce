"use client";

import { useCallback, useEffect, useState } from "react";
import { Eye, Pencil, Plus, Trash2, Users, X } from "lucide-react";
import { adminApi, errorMessage } from "@/lib/api";
import { money } from "@/lib/format";
import type {
  AdminAuditRow,
  AdminCategory,
  AdminCategoryInput,
  AdminCoupon,
  AdminCouponInput,
  AdminOrganization,
  AdminVendor,
  AdminVendorInput,
} from "@/lib/types";
import { SelectField, TextField, apiFailure, centsToInput, parseMoney, type FieldErrors } from "../form";
import { Notice, cls } from "../ui";
import { AdminHeader, useActAs, useOnUnauthorized } from "./admin-shell";

// ── Shared ───────────────────────────────────────────────────────────

const smallPrimary = cls.btnPrimary.replace("h-12", "h-10");
const th = "px-4 py-3 font-semibold text-left";
const td = "px-4 py-3";

/** Loads a list on mount and on demand; 401 goes to sign-in. */
function useList<T>(load: () => Promise<T[]>) {
  const onUnauthorized = useOnUnauthorized();
  const [rows, setRows] = useState<T[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      setRows(await load());
      setFailure(null);
    } catch (err) {
      if (!onUnauthorized(err)) setFailure(errorMessage(err));
    }
  }, [load, onUnauthorized]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading data on mount
    reload();
  }, [reload]);
  return { rows, failure, setFailure, reload };
}

/** A save handler that maps API field errors onto the form. */
function useSave() {
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (op: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setFailure(null);
    setErrors({});
    try {
      await op();
      return true;
    } catch (err) {
      const f = apiFailure(err);
      setErrors(f.fields);
      setFailure(f.message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { errors, setErrors, failure, busy, run };
}

function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <section className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`}>
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-title-lg font-semibold">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="size-9 grid place-items-center rounded-lg text-on-surface-variant hover:bg-surface-container-low">
          <X className="size-[18px]" aria-hidden="true" />
        </button>
      </div>
      {children}
    </section>
  );
}

function Table({ head, children, empty }: { head: React.ReactNode; children: React.ReactNode; empty: boolean }) {
  return (
    <div className={`${cls.card} overflow-x-auto`}>
      <table className="w-full min-w-[720px] font-body text-body-md">
        <thead className="bg-surface-container-low text-label-md text-on-surface-variant">{head}</thead>
        <tbody>
          {empty ? (
            <tr>
              <td colSpan={10} className="px-6 py-10 text-center text-on-surface-variant">
                Nothing here yet.
              </td>
            </tr>
          ) : (
            children
          )}
        </tbody>
      </table>
    </div>
  );
}

function Loading() {
  return <div className="h-40 rounded-xl bg-surface-container animate-pulse" />;
}

function Check({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label htmlFor={id} className="inline-flex items-center gap-2 font-body text-body-md cursor-pointer">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-primary" />
      {label}
    </label>
  );
}

function Pill({ on, yes, no }: { on: boolean; yes: string; no: string }) {
  return (
    <span
      className={`rounded-full px-2.5 py-0.5 text-label-sm font-semibold ${
        on ? "bg-success-container text-on-success-container" : "bg-surface-container text-on-surface-variant"
      }`}
    >
      {on ? yes : no}
    </span>
  );
}

function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className="size-9 inline-grid place-items-center rounded-lg text-on-surface-variant hover:bg-surface-container-low">
      <Pencil className="size-[18px]" aria-hidden="true" />
    </button>
  );
}

// ── Organizations ────────────────────────────────────────────────────

export function OrgsView() {
  const list = useList(adminApi.platform.orgs);
  const vendors = useList(adminApi.platform.vendors);
  const actAs = useActAs();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const save = useSave();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (await save.run(() => adminApi.platform.createOrg(name.trim()))) {
      setName("");
      setCreating(false);
      // The org picker reads the session's orgs: a full load picks the new one up.
      window.location.reload();
    }
  }

  return (
    <>
      <AdminHeader title="Organizations">
        {!creating && (
          <button type="button" className={smallPrimary} onClick={() => setCreating(true)}>
            <Plus className="size-[18px]" aria-hidden="true" />
            New organization
          </button>
        )}
      </AdminHeader>
      <div className="p-4 md:p-8 flex flex-col gap-6">
        {creating && (
          <Panel title="New organization" onClose={() => setCreating(false)}>
            <form onSubmit={submit} noValidate className="flex flex-col gap-4 max-w-md">
              <TextField id="org-name" label="Name" value={name} onChange={setName} error={save.errors.name} />
              {save.failure && <Notice>{save.failure}</Notice>}
              <p className="font-body text-body-sm text-on-surface-variant">Next: add its vendors, then invite an owner from Members.</p>
              <button type="submit" className={`${smallPrimary} self-start`} disabled={save.busy}>
                {save.busy ? "Creating…" : "Create organization"}
              </button>
            </form>
          </Panel>
        )}
        {list.failure && <Notice>{list.failure}</Notice>}
        {list.rows === null ? (
          !list.failure && <Loading />
        ) : (
          <Table
            empty={list.rows.length === 0}
            head={
              <tr>
                <th className={th}>Organization</th>
                <th className={`${th} text-right`}>Vendors</th>
                <th className={`${th} text-right`}>Members</th>
                <th className={th}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            }
          >
            {list.rows.map((o: AdminOrganization) => {
              // Members live on the vendor screens: act as the org's first vendor.
              const firstVendor = vendors.rows?.find((v) => v.org_id === o.id);
              return (
              <tr key={o.id} className="border-t border-outline-variant">
                <td className={td}>
                  <span className="font-semibold">{o.name}</span>
                  <span className="block text-body-sm text-on-surface-variant">{o.slug}</span>
                </td>
                <td className={`${td} text-right tabular-nums`}>{o.vendor_count}</td>
                <td className={`${td} text-right tabular-nums`}>{o.member_count}</td>
                <td className={`${td} text-right`}>
                  <button
                    type="button"
                    className={cls.btnSecondary}
                    disabled={!firstVendor}
                    title={firstVendor ? undefined : "Add a vendor first"}
                    onClick={() => {
                      if (!firstVendor) return;
                      actAs(firstVendor.id, "/admin/members").catch((err) => list.setFailure(errorMessage(err)));
                    }}
                  >
                    <Users className="size-[18px]" aria-hidden="true" />
                    Members
                  </button>
                </td>
              </tr>
              );
            })}
          </Table>
        )}
      </div>
    </>
  );
}

// ── Vendors ──────────────────────────────────────────────────────────

const blankVendor = (orgId = ""): AdminVendorInput => ({
  org_id: orgId,
  name: "",
  location: "",
  notification_email: "",
  cod_enabled: true,
  commission_bps: 1000,
  dispatch_sla: "48h",
  active: true,
});

export function VendorsView() {
  const list = useList(adminApi.platform.vendors);
  const orgs = useList(adminApi.platform.orgs);
  const actAs = useActAs();
  const [editing, setEditing] = useState<{ id?: string; v: AdminVendorInput; commission: string } | null>(null);
  const save = useSave();

  function open(v?: AdminVendor) {
    save.setErrors({});
    if (!v) {
      const input = blankVendor(orgs.rows?.[0]?.id);
      setEditing({ v: input, commission: String(input.commission_bps / 100) });
      return;
    }
    setEditing({
      id: v.id,
      commission: String(v.commission_bps / 100),
      v: {
        name: v.name,
        location: v.location,
        notification_email: v.notification_email ?? "",
        cod_enabled: v.cod_enabled,
        commission_bps: v.commission_bps,
        dispatch_sla: v.dispatch_sla,
        active: v.active,
      },
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const pct = Number(editing.commission);
    if (!/^\d+(\.\d{1,2})?$/.test(editing.commission.trim()) || pct > 100) {
      save.setErrors({ commission_bps: "Enter a percentage from 0 to 100." });
      return;
    }
    const input = { ...editing.v, commission_bps: Math.round(pct * 100) };
    const ok = await save.run(() => (editing.id ? adminApi.platform.updateVendor(editing.id, input) : adminApi.platform.createVendor(input)));
    if (ok) {
      setEditing(null);
      await list.reload();
    }
  }

  const set = <K extends keyof AdminVendorInput>(k: K) => (val: AdminVendorInput[K]) =>
    setEditing((s) => (s ? { ...s, v: { ...s.v, [k]: val } } : s));

  return (
    <>
      <AdminHeader title="Vendors">
        {!editing && (
          <button type="button" className={smallPrimary} onClick={() => open()} disabled={!orgs.rows?.length}>
            <Plus className="size-[18px]" aria-hidden="true" />
            New vendor
          </button>
        )}
      </AdminHeader>
      <div className="p-4 md:p-8 flex flex-col gap-6">
        {editing && (
          <Panel title={editing.id ? `Edit ${editing.v.name}` : "New vendor"} onClose={() => setEditing(null)}>
            <form onSubmit={submit} noValidate className="flex flex-col gap-4">
              <div className="grid gap-4 md:grid-cols-2">
                {!editing.id && (
                  <SelectField id="v-org" label="Organization" value={editing.v.org_id ?? ""} onChange={set("org_id")} error={save.errors.org_id}>
                    {orgs.rows?.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </SelectField>
                )}
                <TextField id="v-name" label="Name" value={editing.v.name} onChange={set("name")} error={save.errors.name} />
                <TextField id="v-location" label="Location" optional value={editing.v.location} onChange={set("location")} error={save.errors.location} />
                <TextField
                  id="v-email"
                  label="Order notification email"
                  optional
                  type="email"
                  value={editing.v.notification_email}
                  onChange={set("notification_email")}
                  error={save.errors.notification_email}
                  hint="Leave empty to send no vendor emails."
                />
                <TextField
                  id="v-commission"
                  label="Commission (%)"
                  inputMode="decimal"
                  value={editing.commission}
                  onChange={(c) => setEditing((s) => (s ? { ...s, commission: c } : s))}
                  error={save.errors.commission_bps}
                />
                <SelectField id="v-sla" label="Dispatch time" value={editing.v.dispatch_sla} onChange={(x) => set("dispatch_sla")(x as AdminVendorInput["dispatch_sla"])} error={save.errors.dispatch_sla}>
                  <option value="24h">Within 24 hours</option>
                  <option value="48h">Within 48 hours</option>
                  <option value="3-5d">3–5 days</option>
                </SelectField>
              </div>
              <div className="flex flex-wrap gap-6">
                <Check id="v-cod" label="Cash on Delivery enabled" checked={editing.v.cod_enabled} onChange={set("cod_enabled")} />
                {editing.id && <Check id="v-active" label="Active (products on the store)" checked={editing.v.active} onChange={set("active")} />}
              </div>
              {save.failure && <Notice>{save.failure}</Notice>}
              <button type="submit" className={`${smallPrimary} self-start`} disabled={save.busy}>
                {save.busy ? "Saving…" : editing.id ? "Save vendor" : "Create vendor"}
              </button>
            </form>
          </Panel>
        )}
        {list.failure && <Notice>{list.failure}</Notice>}
        {list.rows === null ? (
          !list.failure && <Loading />
        ) : (
          <Table
            empty={list.rows.length === 0}
            head={
              <tr>
                <th className={th}>Vendor</th>
                <th className={th}>Organization</th>
                <th className={th}>Notifications</th>
                <th className={`${th} text-right`}>Commission</th>
                <th className={th}>Status</th>
                <th className={th}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            }
          >
            {list.rows.map((v) => (
              <tr key={v.id} className="border-t border-outline-variant">
                <td className={td}>
                  <span className="font-semibold">{v.name}</span>
                  <span className="block text-body-sm text-on-surface-variant">
                    {v.location || "—"} · {v.product_count} product{v.product_count === 1 ? "" : "s"}
                  </span>
                </td>
                <td className={td}>{v.org_name}</td>
                <td className={`${td} text-body-sm`}>{v.notification_email ?? <span className="text-on-surface-variant">Off</span>}</td>
                <td className={`${td} text-right tabular-nums`}>{(v.commission_bps / 100).toFixed(v.commission_bps % 100 ? 2 : 0)}%</td>
                <td className={td}>
                  <Pill on={v.active} yes="Active" no="Inactive" />
                </td>
                <td className={`${td} text-right whitespace-nowrap`}>
                  <button
                    type="button"
                    className={cls.btnSecondary.replace("px-4 h-10", "px-3 h-9")}
                    onClick={() => actAs(v.id).catch((err) => list.setFailure(errorMessage(err)))}
                    title={`Use ${v.name}'s screens as its owner. Changes are logged.`}
                  >
                    <Eye className="size-[18px]" aria-hidden="true" />
                    Act as
                  </button>
                  <EditButton label={`Edit ${v.name}`} onClick={() => open(v)} />
                </td>
              </tr>
            ))}
          </Table>
        )}
      </div>
    </>
  );
}

// ── Coupons ──────────────────────────────────────────────────────────

interface CouponDraft {
  code: string;
  kind: "percent" | "fixed";
  value: string;
  min: string;
  maxUses: string;
  expires: string; // yyyy-mm-dd, end of that day in the admin's time zone
  active: boolean;
}

const blankCoupon: CouponDraft = { code: "", kind: "percent", value: "", min: "", maxUses: "", expires: "", active: true };

function couponDraft(c: AdminCoupon): CouponDraft {
  return {
    code: c.code,
    kind: c.kind,
    value: c.kind === "percent" ? String(c.value) : centsToInput(c.value),
    min: c.min_subtotal_cents ? centsToInput(c.min_subtotal_cents) : "",
    maxUses: c.max_uses == null ? "" : String(c.max_uses),
    expires: c.expires_at ? localDate(new Date(c.expires_at)) : "",
    active: c.active,
  };
}

function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function couponInput(d: CouponDraft): { input?: AdminCouponInput; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const value = d.kind === "percent" ? Number(d.value) : parseMoney(d.value);
  if (d.kind === "percent" ? !/^\d+$/.test(d.value.trim()) : Number.isNaN(value)) errors.value = d.kind === "percent" ? "Enter a whole percentage." : "Enter an amount like 10 or 10.50.";
  const min = d.min.trim() ? parseMoney(d.min) : 0;
  if (Number.isNaN(min)) errors.min_subtotal_cents = "Enter an amount, or leave empty.";
  if (d.maxUses.trim() && !/^\d+$/.test(d.maxUses.trim())) errors.max_uses = "Enter a whole number, or leave empty.";
  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    input: {
      code: d.code.trim().toUpperCase(),
      kind: d.kind,
      value,
      min_subtotal_cents: min,
      max_uses: d.maxUses.trim() ? Number(d.maxUses) : null,
      expires_at: d.expires ? new Date(`${d.expires}T23:59:59`).toISOString() : null,
      active: d.active,
    },
  };
}

function describeCoupon(c: AdminCoupon): string {
  const off = c.kind === "percent" ? `${c.value}% off` : `${money(c.value)} off`;
  return c.min_subtotal_cents ? `${off} orders over ${money(c.min_subtotal_cents)}` : off;
}

export function CouponsView() {
  const list = useList(adminApi.platform.coupons);
  const [editing, setEditing] = useState<{ id?: string; d: CouponDraft; used: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const save = useSave();
  const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const { input, errors } = couponInput(editing.d);
    if (!input) {
      save.setErrors(errors);
      return;
    }
    const ok = await save.run(() => (editing.id ? adminApi.platform.updateCoupon(editing.id, input) : adminApi.platform.createCoupon(input)));
    if (ok) {
      setEditing(null);
      await list.reload();
    }
  }

  async function remove(c: AdminCoupon) {
    if (!window.confirm(`Delete coupon ${c.code}? A coupon that was already used is deactivated instead.`)) return;
    try {
      const r = await adminApi.platform.deleteCoupon(c.id);
      setNote(r.deleted ? `${c.code} deleted.` : `${c.code} was used before, so it was deactivated instead of deleted.`);
      await list.reload();
    } catch (err) {
      list.setFailure(errorMessage(err));
    }
  }

  const set = <K extends keyof CouponDraft>(k: K) => (v: CouponDraft[K]) => setEditing((s) => (s ? { ...s, d: { ...s.d, [k]: v } } : s));

  return (
    <>
      <AdminHeader title="Coupons">
        {!editing && (
          <button
            type="button"
            className={smallPrimary}
            onClick={() => {
              save.setErrors({});
              setEditing({ d: blankCoupon, used: 0 });
            }}
          >
            <Plus className="size-[18px]" aria-hidden="true" />
            New coupon
          </button>
        )}
      </AdminHeader>
      <div className="p-4 md:p-8 flex flex-col gap-6">
        {editing && (
          <Panel title={editing.id ? `Edit ${editing.d.code}` : "New coupon"} onClose={() => setEditing(null)}>
            <form onSubmit={submit} noValidate className="flex flex-col gap-4">
              <div className="grid gap-4 md:grid-cols-3">
                <TextField
                  id="c-code"
                  label="Code"
                  value={editing.d.code}
                  onChange={(v) => set("code")(v.toUpperCase())}
                  error={save.errors.code}
                  disabled={!!editing.id}
                  hint={editing.id ? "Codes can't be changed." : "Letters, digits, - or _."}
                />
                <SelectField id="c-kind" label="Type" value={editing.d.kind} onChange={(v) => set("kind")(v as CouponDraft["kind"])} error={save.errors.kind}>
                  <option value="percent">Percent off</option>
                  <option value="fixed">Amount off (USD)</option>
                </SelectField>
                <TextField id="c-value" label={editing.d.kind === "percent" ? "Percent" : "Amount"} inputMode="decimal" value={editing.d.value} onChange={set("value")} error={save.errors.value} />
                <TextField id="c-min" label="Minimum subtotal" optional inputMode="decimal" value={editing.d.min} onChange={set("min")} error={save.errors.min_subtotal_cents} />
                <TextField
                  id="c-max"
                  label="Maximum uses"
                  optional
                  inputMode="numeric"
                  value={editing.d.maxUses}
                  onChange={set("maxUses")}
                  error={save.errors.max_uses}
                  hint={editing.id ? `Used ${editing.used} time${editing.used === 1 ? "" : "s"} so far.` : "Empty means unlimited."}
                />
                <TextField id="c-expires" label="Expires after" optional type="date" value={editing.d.expires} onChange={set("expires")} error={save.errors.expires_at} />
              </div>
              <Check id="c-active" label="Active" checked={editing.d.active} onChange={set("active")} />
              {save.failure && <Notice>{save.failure}</Notice>}
              <button type="submit" className={`${smallPrimary} self-start`} disabled={save.busy}>
                {save.busy ? "Saving…" : editing.id ? "Save coupon" : "Create coupon"}
              </button>
            </form>
          </Panel>
        )}
        {note && <Notice tone="info">{note}</Notice>}
        {list.failure && <Notice>{list.failure}</Notice>}
        {list.rows === null ? (
          !list.failure && <Loading />
        ) : (
          <Table
            empty={list.rows.length === 0}
            head={
              <tr>
                <th className={th}>Code</th>
                <th className={th}>Discount</th>
                <th className={`${th} text-right`}>Used</th>
                <th className={th}>Expires</th>
                <th className={th}>Status</th>
                <th className={th}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            }
          >
            {list.rows.map((c) => {
              const expired = c.expires_at !== null && new Date(c.expires_at) < new Date();
              return (
                <tr key={c.id} className="border-t border-outline-variant">
                  <td className={`${td} font-mono font-semibold`}>{c.code}</td>
                  <td className={td}>{describeCoupon(c)}</td>
                  <td className={`${td} text-right tabular-nums`}>
                    {c.used_count}
                    {c.max_uses != null && ` / ${c.max_uses}`}
                  </td>
                  <td className={td}>{c.expires_at ? dateFmt.format(new Date(c.expires_at)) : "Never"}</td>
                  <td className={td}>
                    <Pill on={c.active && !expired} yes="Active" no={expired ? "Expired" : "Inactive"} />
                  </td>
                  <td className={`${td} text-right whitespace-nowrap`}>
                    <EditButton
                      label={`Edit ${c.code}`}
                      onClick={() => {
                        save.setErrors({});
                        setEditing({ id: c.id, d: couponDraft(c), used: c.used_count });
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => remove(c)}
                      aria-label={`Delete ${c.code}`}
                      className="size-9 inline-grid place-items-center rounded-lg text-on-surface-variant hover:bg-error-container hover:text-on-error-container"
                    >
                      <Trash2 className="size-[18px]" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
      </div>
    </>
  );
}

// ── Categories ───────────────────────────────────────────────────────

export function CategoriesView() {
  const list = useList(adminApi.platform.categories);
  const [editing, setEditing] = useState<{ id?: string; c: AdminCategoryInput; position: string } | null>(null);
  const save = useSave();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    if (!/^\d+$/.test(editing.position.trim())) {
      save.setErrors({ position: "Enter a whole number." });
      return;
    }
    const input = { ...editing.c, name: editing.c.name.trim(), slug: editing.c.slug?.trim(), position: Number(editing.position) };
    const ok = await save.run(() => (editing.id ? adminApi.platform.updateCategory(editing.id, input) : adminApi.platform.createCategory(input)));
    if (ok) {
      setEditing(null);
      await list.reload();
    }
  }

  async function remove(c: AdminCategory) {
    if (!window.confirm(`Delete category ${c.name}?`)) return;
    try {
      await adminApi.platform.deleteCategory(c.id);
      await list.reload();
    } catch (err) {
      list.setFailure(errorMessage(err));
    }
  }

  const rows = list.rows ?? [];
  const tops = rows.filter((c) => !c.parent_id);
  const ordered = tops.flatMap((t) => [t, ...rows.filter((c) => c.parent_id === t.id)]);
  const set = <K extends keyof AdminCategoryInput>(k: K) => (v: AdminCategoryInput[K]) => setEditing((s) => (s ? { ...s, c: { ...s.c, [k]: v } } : s));

  return (
    <>
      <AdminHeader title="Categories">
        {!editing && (
          <button
            type="button"
            className={smallPrimary}
            onClick={() => {
              save.setErrors({});
              setEditing({ c: { name: "", slug: "", parent_id: null, position: 0 }, position: String(rows.length + 1) });
            }}
          >
            <Plus className="size-[18px]" aria-hidden="true" />
            New category
          </button>
        )}
      </AdminHeader>
      <div className="p-4 md:p-8 flex flex-col gap-6">
        {editing && (
          <Panel title={editing.id ? `Edit ${editing.c.name}` : "New category"} onClose={() => setEditing(null)}>
            <form onSubmit={submit} noValidate className="flex flex-col gap-4">
              <div className="grid gap-4 md:grid-cols-2">
                <TextField id="cat-name" label="Name" value={editing.c.name} onChange={set("name")} error={save.errors.name} />
                <TextField id="cat-slug" label="URL slug" optional value={editing.c.slug ?? ""} onChange={set("slug")} error={save.errors.slug} hint="Made from the name when empty." />
                <SelectField id="cat-parent" label="Parent" value={editing.c.parent_id ?? ""} onChange={(v) => set("parent_id")(v || null)} error={save.errors.parent_id}>
                  <option value="">None (top level)</option>
                  {tops
                    .filter((t) => t.id !== editing.id)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                </SelectField>
                <TextField
                  id="cat-pos"
                  label="Position"
                  inputMode="numeric"
                  value={editing.position}
                  onChange={(v) => setEditing((s) => (s ? { ...s, position: v } : s))}
                  error={save.errors.position}
                  hint="Lower comes first."
                />
              </div>
              {save.failure && <Notice>{save.failure}</Notice>}
              <button type="submit" className={`${smallPrimary} self-start`} disabled={save.busy}>
                {save.busy ? "Saving…" : editing.id ? "Save category" : "Create category"}
              </button>
            </form>
          </Panel>
        )}
        {list.failure && <Notice>{list.failure}</Notice>}
        {list.rows === null ? (
          !list.failure && <Loading />
        ) : (
          <Table
            empty={rows.length === 0}
            head={
              <tr>
                <th className={th}>Category</th>
                <th className={th}>Slug</th>
                <th className={`${th} text-right`}>Products</th>
                <th className={`${th} text-right`}>Position</th>
                <th className={th}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            }
          >
            {ordered.map((c) => (
              <tr key={c.id} className="border-t border-outline-variant">
                <td className={`${td} ${c.parent_id ? "pl-10" : "font-semibold"}`}>
                  {c.parent_id && <span className="text-on-surface-variant mr-1" aria-hidden="true">↳</span>}
                  {c.name}
                </td>
                <td className={`${td} font-mono text-mono-md`}>{c.slug}</td>
                <td className={`${td} text-right tabular-nums`}>{c.product_count}</td>
                <td className={`${td} text-right tabular-nums`}>{c.position}</td>
                <td className={`${td} text-right whitespace-nowrap`}>
                  <EditButton
                    label={`Edit ${c.name}`}
                    onClick={() => {
                      save.setErrors({});
                      setEditing({ id: c.id, c: { name: c.name, slug: c.slug, parent_id: c.parent_id, position: c.position }, position: String(c.position) });
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => remove(c)}
                    aria-label={`Delete ${c.name}`}
                    className="size-9 inline-grid place-items-center rounded-lg text-on-surface-variant hover:bg-error-container hover:text-on-error-container"
                  >
                    <Trash2 className="size-[18px]" aria-hidden="true" />
                  </button>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </div>
    </>
  );
}

// ── Audit log ────────────────────────────────────────────────────────

const auditTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function auditAction(r: AdminAuditRow): string {
  if (r.action === "act.start") return "Started acting";
  if (r.action === "act.exit") return "Stopped acting";
  return `${r.method} ${r.route.replace("/admin/vendors/:vendor", "") || "/"}`;
}

/** What super admins did while acting as a vendor (newest 200). */
export function AuditView() {
  const [vendor, setVendor] = useState("");
  const vendors = useList(adminApi.platform.vendors);
  const load = useCallback(() => adminApi.platform.audit(vendor || undefined), [vendor]);
  const list = useList(load);
  return (
    <>
      <AdminHeader title="Audit log" />
      <div className="p-4 md:p-8 flex flex-col gap-6">
        <p className="font-body text-body-md text-on-surface-variant max-w-2xl">
          Every time a super admin acts as a vendor: when it starts and ends, and each change made meanwhile, including
          ones that were refused.
        </p>
        <div className="max-w-xs">
          <SelectField id="audit-vendor" label="Vendor" value={vendor} onChange={setVendor}>
            <option value="">All vendors</option>
            {vendors.rows?.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </SelectField>
        </div>
        {list.failure && <Notice>{list.failure}</Notice>}
        {list.rows === null ? (
          !list.failure && <Loading />
        ) : (
          <Table
            empty={list.rows.length === 0}
            head={
              <tr>
                <th className={th}>When</th>
                <th className={th}>Who</th>
                <th className={th}>Vendor</th>
                <th className={th}>Action</th>
                <th className={`${th} text-right`}>Result</th>
              </tr>
            }
          >
            {list.rows.map((r) => (
              <tr key={r.id} className="border-t border-outline-variant">
                <td className={`${td} whitespace-nowrap tabular-nums`}>{auditTime.format(new Date(r.created_at))}</td>
                <td className={`${td} text-body-sm`}>{r.actor_email}</td>
                <td className={td}>{r.vendor_name || "—"}</td>
                <td className={td}>
                  <span className={r.action === "request" ? "font-mono text-body-sm" : "font-semibold"}>{auditAction(r)}</span>
                  {r.action === "request" && <span className="block text-body-sm text-on-surface-variant break-all">{r.path}</span>}
                </td>
                <td className={`${td} text-right`}>
                  {r.action === "request" ? <Pill on={r.status < 400} yes={String(r.status)} no={String(r.status)} /> : "—"}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </div>
    </>
  );
}
