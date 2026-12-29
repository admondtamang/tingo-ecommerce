"use client";

import Link from "next/link";
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useMemo, useState } from "react";
import { Eye, Pencil, Plus, Trash2, Users, X } from "lucide-react";
import { adminApi, errorMessage } from "@/lib/api";
import { money } from "@/lib/format";
import type {
  AdminAuditParams,
  AdminAuditRow,
  AdminCouponParams,
  AdminVendorParams,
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
import { AdminHeader, useActAs } from "./admin-shell";
import { DataTable, Pagination } from "./list/data-table";
import { DateFilter, FilterSelect, SearchInput } from "./list/search-input";
import { useListParams, type ListParamsState } from "./list/use-list-params";
import { adminKeys } from "./query-keys";
import { VendorFilter, useOrgOptions } from "./vendor-filter";

// ── Shared ───────────────────────────────────────────────────────────

export const smallPrimary = cls.btnPrimary.replace("h-12", "h-10");
const iconBtn = "size-9 inline-grid place-items-center rounded-lg text-on-surface-variant hover:bg-surface-container-low";
const deleteBtn = "size-9 inline-grid place-items-center rounded-lg text-on-surface-variant hover:bg-error-container hover:text-on-error-container";

/** One page of a platform list, kept while the next page loads. */
export function usePlatformList<P extends object, R>(list: string, params: P, load: (p: P) => Promise<R>) {
  return useQuery({ queryKey: adminKeys.platform(list, params), queryFn: () => load(params), placeholderData: keepPreviousData });
}

export function SortSelect({ id, lp, options }: { id: string; lp: Pick<ListParamsState, "sort" | "set">; options: { value: string; label: string }[] }) {
  return (
    <FilterSelect id={id} label="Sort" value={lp.sort} onChange={(v) => lp.set({ sort: v })} className="md:hidden">
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </FilterSelect>
  );
}

/** A save handler that maps API field errors onto the form. */
export function useSave() {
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

export function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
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

export function Check({ id, label, checked, onChange, describedBy }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void; describedBy?: string }) {
  return (
    <label htmlFor={id} className="inline-flex items-center gap-2 font-body text-body-md cursor-pointer">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-describedby={describedBy} className="size-4 accent-primary" />
      {label}
    </label>
  );
}

export function Pill({ on, yes, no }: { on: boolean; yes: string; no: string }) {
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

export function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className={iconBtn}>
      <Pencil className="size-[18px]" aria-hidden="true" />
    </button>
  );
}

// ── Organizations ────────────────────────────────────────────────────

const orgCol = createColumnHelper<AdminOrganization>();
const orgColumns = [
  orgCol.accessor("name", {
    id: "name",
    header: "Organization",
    enableSorting: true,
    cell: (c) => (
      <>
        <span className="font-semibold">{c.getValue()}</span>
        <span className="block text-body-sm text-on-surface-variant">{c.row.original.slug}</span>
      </>
    ),
  }),
  orgCol.accessor("vendor_count", { header: "Vendors", meta: { align: "right", className: "tabular-nums" } }),
  orgCol.accessor("member_count", { header: "Members", meta: { align: "right", className: "tabular-nums" } }),
  orgCol.accessor("created_at", {
    id: "created_at",
    header: "Created",
    enableSorting: true,
    cell: (c) => shortDate.format(new Date(c.getValue())),
    meta: { descFirst: true, className: "whitespace-nowrap tabular-nums" },
  }),
  orgCol.display({
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    cell: (c) => {
      const o = c.row.original;
      return o.first_vendor_id ? (
        <Link href={`/admin/platform/v/${o.first_vendor_id}/members`} className={cls.btnSecondary}>
          <Users className="size-[18px]" aria-hidden="true" />
          Members
        </Link>
      ) : (
        <button type="button" className={cls.btnSecondary} disabled title="Add a vendor first">
          <Users className="size-[18px]" aria-hidden="true" />
          Members
        </button>
      );
    },
    meta: { align: "right" },
  }),
];
export const shortDate = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function OrgsView() {
  const qc = useQueryClient();
  const lp = useListParams({ defaultSort: "name" });
  const query = usePlatformList("orgs", lp.params, adminApi.platform.orgs);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const save = useSave();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (await save.run(() => adminApi.platform.createOrg(name.trim()))) {
      setName("");
      setCreating(false);
      // Every org list (and the org choices in forms) picks it up.
      await qc.invalidateQueries({ queryKey: adminKeys.platform("orgs") });
    }
  }

  const data = query.data;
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
      <div className="p-4 md:p-8 flex flex-col gap-4">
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
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput value={lp.q} onChange={(q) => lp.set({ q })} label="Search organizations" placeholder="Search organizations…" className="w-full sm:w-72" />
          <SortSelect
            id="org-sort"
            lp={lp}
            options={[
              { value: "name", label: "Name A–Z" },
              { value: "-created_at", label: "Newest first" },
            ]}
          />
        </div>
        {query.isError && <Notice>{errorMessage(query.error)}</Notice>}
        <DataTable
          columns={orgColumns}
          data={data?.items}
          sort={lp.sort}
          onSort={(sort) => lp.set({ sort })}
          loading={query.isFetching}
          empty={lp.q ? `No organizations matching “${lp.q}”.` : "No organizations yet."}
          getRowId={(o) => o.id}
          caption="Organizations"
        />
        {data && <Pagination page={data.page} perPage={data.per_page} total={data.total} onPage={(page) => lp.set({ page })} onPerPage={(per_page) => lp.set({ per_page })} />}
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

const vendorCol = createColumnHelper<AdminVendor>();

export function VendorsView() {
  const qc = useQueryClient();
  const lp = useListParams({ defaultSort: "org", filters: ["org_id", "active"] as const });
  const query = usePlatformList("vendors", lp.params as AdminVendorParams, adminApi.platform.vendors);
  const orgs = useOrgOptions();
  const actAs = useActAs();
  const [actFailure, setActFailure] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id?: string; v: AdminVendorInput; commission: string } | null>(null);
  const save = useSave();

  function open(v?: AdminVendor) {
    save.setErrors({});
    if (!v) {
      const input = blankVendor(lp.filters.org_id ?? orgs.data?.[0]?.id);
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
      // Vendor names and counts show on many screens.
      await qc.invalidateQueries({ queryKey: adminKeys.all });
    }
  }

  // Rebuilt each render: the actions read the current filters and org options.
  const columns = [
      vendorCol.accessor("name", {
        id: "name",
        header: "Vendor",
        enableSorting: true,
        cell: (c) => (
          <>
            <span className="font-semibold">{c.getValue()}</span>
            <span className="block text-body-sm text-on-surface-variant">{c.row.original.location || "—"}</span>
          </>
        ),
      }),
      vendorCol.accessor("org_name", { id: "org", header: "Organization", enableSorting: true }),
      vendorCol.accessor("notification_email", {
        header: "Notifications",
        cell: (c) => c.getValue() ?? <span className="text-on-surface-variant">Off</span>,
        meta: { className: "text-body-sm" },
      }),
      vendorCol.accessor("product_count", { id: "products", header: "Products", enableSorting: true, meta: { align: "right", descFirst: true, className: "tabular-nums" } }),
      vendorCol.accessor("commission_bps", {
        header: "Commission",
        cell: (c) => `${(c.getValue() / 100).toFixed(c.getValue() % 100 ? 2 : 0)}%`,
        meta: { align: "right", className: "tabular-nums" },
      }),
      vendorCol.accessor("active", { header: "Status", cell: (c) => <Pill on={c.getValue()} yes="Active" no="Inactive" /> }),
      vendorCol.display({
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: (c) => {
          const v = c.row.original;
          return (
            <span className="inline-flex items-center gap-1">
              <button
                type="button"
                className={cls.btnSecondary.replace("px-4 h-10", "px-3 h-9")}
                onClick={() => actAs(v.id).catch((err) => setActFailure(errorMessage(err)))}
                title={`Use ${v.name}'s screens as its owner. Changes are logged.`}
              >
                <Eye className="size-[18px]" aria-hidden="true" />
                Act as
              </button>
              <EditButton label={`Edit ${v.name}`} onClick={() => open(v)} />
            </span>
          );
        },
        meta: { align: "right", className: "whitespace-nowrap" },
      }),
  ];

  const data = query.data;
  const filtered = !!(lp.q || lp.filters.org_id || lp.filters.active);
  const set = <K extends keyof AdminVendorInput>(k: K) => (val: AdminVendorInput[K]) =>
    setEditing((s) => (s ? { ...s, v: { ...s.v, [k]: val } } : s));

  return (
    <>
      <AdminHeader title="Vendors">
        {!editing && (
          <button type="button" className={smallPrimary} onClick={() => open()} disabled={!orgs.data?.length}>
            <Plus className="size-[18px]" aria-hidden="true" />
            New vendor
          </button>
        )}
      </AdminHeader>
      <div className="p-4 md:p-8 flex flex-col gap-4">
        {editing && (
          <Panel title={editing.id ? `Edit ${editing.v.name}` : "New vendor"} onClose={() => setEditing(null)}>
            <form onSubmit={submit} noValidate className="flex flex-col gap-4">
              <div className="grid gap-4 md:grid-cols-2">
                {!editing.id && (
                  <SelectField id="v-org" label="Organization" value={editing.v.org_id ?? ""} onChange={set("org_id")} error={save.errors.org_id}>
                    {orgs.data?.map((o) => (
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
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput value={lp.q} onChange={(q) => lp.set({ q })} label="Search vendors" placeholder="Search vendors…" className="w-full sm:w-72" />
          <FilterSelect id="vendor-org" label="Organization" value={lp.filters.org_id ?? ""} onChange={(v) => lp.set({ org_id: v })}>
            <option value="">All</option>
            {orgs.data?.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect id="vendor-active" label="Status" value={lp.filters.active ?? ""} onChange={(v) => lp.set({ active: v })}>
            <option value="">All</option>
            <option value="true">Active</option>
            <option value="false">Inactive</option>
          </FilterSelect>
          <SortSelect
            id="vendor-sort"
            lp={lp}
            options={[
              { value: "org", label: "Organization" },
              { value: "name", label: "Name A–Z" },
              { value: "-products", label: "Most products" },
              { value: "-created_at", label: "Newest first" },
            ]}
          />
        </div>
        {actFailure && <Notice>{actFailure}</Notice>}
        {query.isError && <Notice>{errorMessage(query.error)}</Notice>}
        <DataTable
          columns={columns}
          data={data?.items}
          sort={lp.sort}
          onSort={(sort) => lp.set({ sort })}
          loading={query.isFetching}
          empty={filtered ? "No vendors match these filters." : "No vendors yet."}
          getRowId={(v) => v.id}
          minWidth={960}
          caption="Vendors"
        />
        {data && <Pagination page={data.page} perPage={data.per_page} total={data.total} onPage={(page) => lp.set({ page })} onPerPage={(per_page) => lp.set({ per_page })} />}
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
  const off = c.kind === "percent" ? `${c.value}% off` : `${money(c.value, "USD")} off`;
  return c.min_subtotal_cents ? `${off} orders over ${money(c.min_subtotal_cents, "USD")}` : off;
}

const couponCol = createColumnHelper<AdminCoupon>();
const couponDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });

export function CouponsView() {
  const qc = useQueryClient();
  const lp = useListParams({ defaultSort: "-created_at", filters: ["active"] as const });
  const query = usePlatformList("coupons", lp.params as AdminCouponParams, adminApi.platform.coupons);
  const reload = () => qc.invalidateQueries({ queryKey: adminKeys.platform("coupons") });
  const [editing, setEditing] = useState<{ id?: string; d: CouponDraft; used: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const save = useSave();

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
      await reload();
    }
  }

  async function remove(c: AdminCoupon) {
    if (!window.confirm(`Delete coupon ${c.code}? A coupon that was already used is deactivated instead.`)) return;
    setFailure(null);
    try {
      const r = await adminApi.platform.deleteCoupon(c.id);
      setNote(r.deleted ? `${c.code} deleted.` : `${c.code} was used before, so it was deactivated instead of deleted.`);
      await reload();
    } catch (err) {
      setFailure(errorMessage(err));
    }
  }

  const set = <K extends keyof CouponDraft>(k: K) => (v: CouponDraft[K]) => setEditing((s) => (s ? { ...s, d: { ...s.d, [k]: v } } : s));

  const columns = [
    couponCol.accessor("code", { id: "code", header: "Code", enableSorting: true, meta: { className: "font-mono font-semibold" } }),
    couponCol.display({ id: "discount", header: "Discount", cell: (c) => describeCoupon(c.row.original) }),
    couponCol.accessor("used_count", {
      id: "used",
      header: "Used",
      enableSorting: true,
      cell: (c) => `${c.getValue()}${c.row.original.max_uses != null ? ` / ${c.row.original.max_uses}` : ""}`,
      meta: { align: "right", descFirst: true, className: "tabular-nums" },
    }),
    couponCol.accessor("expires_at", {
      id: "expires_at",
      header: "Expires",
      enableSorting: true,
      cell: (c) => (c.getValue() ? couponDate.format(new Date(c.getValue()!)) : "Never"),
      meta: { className: "whitespace-nowrap" },
    }),
    couponCol.display({
      id: "status",
      header: "Status",
      cell: (c) => {
        const expired = c.row.original.expires_at !== null && new Date(c.row.original.expires_at) < new Date();
        return <Pill on={c.row.original.active && !expired} yes="Active" no={expired ? "Expired" : "Inactive"} />;
      },
    }),
    couponCol.display({
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      cell: (c) => {
        const cp = c.row.original;
        return (
          <span className="inline-flex">
            <EditButton
              label={`Edit ${cp.code}`}
              onClick={() => {
                save.setErrors({});
                setEditing({ id: cp.id, d: couponDraft(cp), used: cp.used_count });
              }}
            />
            <button type="button" onClick={() => remove(cp)} aria-label={`Delete ${cp.code}`} className={deleteBtn}>
              <Trash2 className="size-[18px]" aria-hidden="true" />
            </button>
          </span>
        );
      },
      meta: { align: "right", className: "whitespace-nowrap" },
    }),
  ];
  const data = query.data;
  const filtered = !!(lp.q || lp.filters.active);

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
                <TextField
                  id="c-value"
                  label={editing.d.kind === "percent" ? "Percent" : "Amount (USD)"}
                  inputMode="decimal"
                  value={editing.d.value}
                  onChange={set("value")}
                  error={save.errors.value}
                  hint={editing.d.kind === "fixed" ? "Not accepted on carts in rupees." : undefined}
                />
                <TextField
                  id="c-min"
                  label="Minimum subtotal (USD)"
                  optional
                  inputMode="decimal"
                  value={editing.d.min}
                  onChange={set("min")}
                  error={save.errors.min_subtotal_cents}
                  hint="A coupon with a minimum is not accepted on carts in rupees."
                />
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
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput value={lp.q} onChange={(q) => lp.set({ q })} label="Search coupons" placeholder="Search codes…" className="w-full sm:w-64" />
          <FilterSelect id="coupon-active" label="Status" value={lp.filters.active ?? ""} onChange={(v) => lp.set({ active: v })}>
            <option value="">All</option>
            <option value="true">Active</option>
            <option value="false">Inactive</option>
          </FilterSelect>
          <SortSelect
            id="coupon-sort"
            lp={lp}
            options={[
              { value: "-created_at", label: "Newest first" },
              { value: "code", label: "Code A–Z" },
              { value: "-used", label: "Most used" },
              { value: "expires_at", label: "Expires soonest" },
            ]}
          />
        </div>
        {note && <Notice tone="info">{note}</Notice>}
        {failure && <Notice>{failure}</Notice>}
        {query.isError && <Notice>{errorMessage(query.error)}</Notice>}
        <DataTable
          columns={columns}
          data={data?.items}
          sort={lp.sort}
          onSort={(sort) => lp.set({ sort })}
          loading={query.isFetching}
          empty={filtered ? "No coupons match these filters." : "No coupons yet."}
          getRowId={(c) => c.id}
          caption="Coupons"
        />
        {data && <Pagination page={data.page} perPage={data.per_page} total={data.total} onPage={(page) => lp.set({ page })} onPerPage={(per_page) => lp.set({ per_page })} />}
      </div>
    </>
  );
}

// ── Categories ───────────────────────────────────────────────────────

const catCol = createColumnHelper<AdminCategory>();

export function CategoriesView() {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: adminKeys.platform("categories"), queryFn: adminApi.platform.categories });
  // Category names and counts also show in product filters and forms.
  const reload = () => qc.invalidateQueries({ queryKey: adminKeys.all });
  const [editing, setEditing] = useState<{ id?: string; c: AdminCategoryInput; position: string } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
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
      await reload();
    }
  }

  async function remove(c: AdminCategory) {
    if (!window.confirm(`Delete category ${c.name}?`)) return;
    setFailure(null);
    try {
      await adminApi.platform.deleteCategory(c.id);
      await reload();
    } catch (err) {
      setFailure(errorMessage(err));
    }
  }

  const rows = query.data ?? [];
  const tops = rows.filter((c) => !c.parent_id);
  const ordered = tops.flatMap((t) => [t, ...rows.filter((c) => c.parent_id === t.id)]);
  const set = <K extends keyof AdminCategoryInput>(k: K) => (v: AdminCategoryInput[K]) => setEditing((s) => (s ? { ...s, c: { ...s.c, [k]: v } } : s));

  const columns = [
    catCol.accessor("name", {
      header: "Category",
      cell: (c) =>
        c.row.original.parent_id ? (
          <span className="pl-6">
            <span className="text-on-surface-variant mr-1" aria-hidden="true">
              ↳
            </span>
            {c.getValue()}
          </span>
        ) : (
          <span className="font-semibold">{c.getValue()}</span>
        ),
    }),
    catCol.accessor("slug", { header: "Slug", meta: { className: "font-mono text-mono-md" } }),
    catCol.accessor("product_count", { header: "Products", meta: { align: "right", className: "tabular-nums" } }),
    catCol.accessor("position", { header: "Position", meta: { align: "right", className: "tabular-nums" } }),
    catCol.display({
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      cell: (cell) => {
        const c = cell.row.original;
        return (
          <span className="inline-flex">
            <EditButton
              label={`Edit ${c.name}`}
              onClick={() => {
                save.setErrors({});
                setEditing({ id: c.id, c: { name: c.name, slug: c.slug, parent_id: c.parent_id, position: c.position }, position: String(c.position) });
              }}
            />
            <button type="button" onClick={() => remove(c)} aria-label={`Delete ${c.name}`} className={deleteBtn}>
              <Trash2 className="size-[18px]" aria-hidden="true" />
            </button>
          </span>
        );
      },
      meta: { align: "right", className: "whitespace-nowrap" },
    }),
  ];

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
        {failure && <Notice>{failure}</Notice>}
        {query.isError && <Notice>{errorMessage(query.error)}</Notice>}
        <DataTable columns={columns} data={query.data && ordered} loading={query.isFetching} empty="No categories yet." getRowId={(c) => c.id} caption="Categories" />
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

const auditCol = createColumnHelper<AdminAuditRow>();
const auditColumns = [
  auditCol.accessor("created_at", {
    header: "When",
    cell: (c) => auditTime.format(new Date(c.getValue())),
    meta: { className: "whitespace-nowrap tabular-nums" },
  }),
  auditCol.accessor("actor_email", { header: "Who", meta: { className: "text-body-sm" } }),
  auditCol.accessor("vendor_name", { header: "Vendor", cell: (c) => c.getValue() || "—" }),
  auditCol.display({
    id: "action",
    header: "Action",
    cell: (c) => {
      const r = c.row.original;
      return (
        <>
          <span className={r.action === "request" ? "font-mono text-body-sm" : "font-semibold"}>{auditAction(r)}</span>
          {r.action === "request" && <span className="block text-body-sm text-on-surface-variant break-all">{r.path}</span>}
        </>
      );
    },
  }),
  auditCol.accessor("status", {
    header: "Result",
    cell: (c) => (c.row.original.action === "request" ? <Pill on={c.getValue() < 400} yes={String(c.getValue())} no={String(c.getValue())} /> : "—"),
    meta: { align: "right" },
  }),
];

/** What super admins changed (including refused changes), and their masquerades. Newest first, 50 at a time. */
export function AuditView() {
  const lp = useListParams({ defaultSort: "", filters: ["vendor_id", "action", "failed", "from", "to"] as const });
  const params = { q: lp.q || undefined, ...lp.filters } as Omit<AdminAuditParams, "cursor">;
  const query = useInfiniteQuery({
    queryKey: adminKeys.platform("audit", params),
    queryFn: ({ pageParam }) => adminApi.platform.audit({ ...params, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
  const rows = useMemo(() => query.data?.pages.flatMap((p) => p.items), [query.data]);
  const filtered = !!(lp.q || Object.keys(lp.filters).length);

  return (
    <>
      <AdminHeader title="Audit log" />
      <div className="p-4 md:p-8 flex flex-col gap-4">
        <p className="font-body text-body-md text-on-surface-variant max-w-2xl">
          Every change a super admin makes, including ones that were refused, and when they start and stop acting as a
          vendor.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput value={lp.q} onChange={(q) => lp.set({ q })} label="Search by admin email" placeholder="Admin email…" className="w-full sm:w-64" />
          <VendorFilter value={lp.filters.vendor_id ?? ""} onChange={(v) => lp.set({ vendor_id: v })} />
          <FilterSelect id="audit-action" label="Action" value={lp.filters.action ?? ""} onChange={(v) => lp.set({ action: v })}>
            <option value="">All</option>
            <option value="request">Changes</option>
            <option value="act.start">Started acting</option>
            <option value="act.exit">Stopped acting</option>
          </FilterSelect>
          <FilterSelect id="audit-failed" label="Result" value={lp.filters.failed ?? ""} onChange={(v) => lp.set({ failed: v })}>
            <option value="">All</option>
            <option value="true">Refused</option>
            <option value="false">Succeeded</option>
          </FilterSelect>
          <DateFilter id="audit-from" label="From" value={lp.filters.from ?? ""} onChange={(v) => lp.set({ from: v })} />
          <DateFilter id="audit-to" label="To" value={lp.filters.to ?? ""} onChange={(v) => lp.set({ to: v })} />
          {filtered && (
            <button
              type="button"
              onClick={() => lp.set({ q: undefined, vendor_id: undefined, action: undefined, failed: undefined, from: undefined, to: undefined })}
              className="inline-flex items-center gap-1 h-9 px-3 rounded-lg font-body text-label-md font-semibold text-primary hover:bg-primary/10"
            >
              <X className="size-4" aria-hidden="true" />
              Clear filters
            </button>
          )}
        </div>
        {query.isError && <Notice>{errorMessage(query.error)}</Notice>}
        <DataTable
          columns={auditColumns}
          data={rows}
          loading={query.isFetching && !query.isFetchingNextPage}
          empty={filtered ? "Nothing matches these filters." : "Nothing logged yet."}
          getRowId={(r) => String(r.id)}
          caption="Audit log"
        />
        {query.hasNextPage && (
          <button type="button" className={`${cls.btnSecondary} self-center`} onClick={() => query.fetchNextPage()} disabled={query.isFetchingNextPage}>
            {query.isFetchingNextPage ? "Loading…" : "Load older entries"}
          </button>
        )}
      </div>
    </>
  );
}
