"use client";

import { useQueryClient } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useCallback, useMemo, useState } from "react";
import { Button, IconButton } from "@/components/ds/button";
import { Card } from "@/components/ds/card";
import { Checkbox } from "@/components/ds/choice";
import { DataTable, Pagination } from "@/components/ds/data-table";
import { DateField } from "@/components/ds/date-picker";
import { useConfirm } from "@/components/ds/dialog";
import { TextField } from "@/components/ds/field";
import { Add, Edit2, Trash } from "@/components/ds/icons";
import { InlineAlert } from "@/components/ds/inline-alert";
import { SelectField } from "@/components/ds/select";
import { SidePanel } from "@/components/ds/side-panel";
import { FilterSelect, SearchInput, TableToolbar } from "@/components/ds/table-toolbar";
import { adminApi, errorMessage } from "@/lib/api";
import { toIso } from "@/lib/days";
import { centsToInput, focusInvalid, parseMoney, type FieldErrors } from "@/lib/form";
import { money } from "@/lib/format";
import type { AdminCoupon, AdminCouponInput, AdminCouponParams } from "@/lib/types";
import { AdminHeader } from "./admin-shell";
import { AdminPage, OnOffBadge, SortSelect, shortDate, usePlatformList, useSave } from "./common";
import { useListParams } from "./list/use-list-params";
import { adminKeys } from "./query-keys";

/** What is in the panel. Without a `row` it adds a coupon. */
interface CouponDraft {
  row?: AdminCoupon;
  code: string;
  kind: "percent" | "fixed";
  value: string;
  min: string;
  maxUses: string;
  expires: string; // yyyy-mm-dd, end of that day in the admin's time zone
  active: boolean;
  dirty?: boolean;
}

const blankCoupon: CouponDraft = { code: "", kind: "percent", value: "", min: "", maxUses: "", expires: "", active: true };

function couponDraft(c: AdminCoupon): CouponDraft {
  return {
    row: c,
    code: c.code,
    kind: c.kind,
    value: c.kind === "percent" ? String(c.value) : centsToInput(c.value),
    min: c.min_subtotal_cents ? centsToInput(c.min_subtotal_cents) : "",
    maxUses: c.max_uses == null ? "" : String(c.max_uses),
    expires: c.expires_at ? toIso(new Date(c.expires_at)) : "",
    active: c.active,
  };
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

const col = createColumnHelper<AdminCoupon>();
const dataColumns = [
  col.accessor("code", { id: "code", header: "Code", enableSorting: true, meta: { className: "font-mono font-semibold" } }),
  col.display({ id: "discount", header: "Discount", cell: (c) => describeCoupon(c.row.original) }),
  col.accessor("used_count", {
    id: "used",
    header: "Used",
    enableSorting: true,
    cell: (c) => `${c.getValue()}${c.row.original.max_uses != null ? ` / ${c.row.original.max_uses}` : ""}`,
    meta: { align: "right", descFirst: true, className: "tabular-nums" },
  }),
  col.accessor("expires_at", {
    id: "expires_at",
    header: "Expires",
    enableSorting: true,
    cell: (c) => (c.getValue() ? shortDate.format(new Date(c.getValue()!)) : "Never"),
    meta: { className: "tabular-nums" },
  }),
  col.display({
    id: "status",
    header: "Status",
    cell: (c) => {
      const expired = c.row.original.expires_at !== null && new Date(c.row.original.expires_at) < new Date();
      return <OnOffBadge on={c.row.original.active && !expired} yes="Active" no={expired ? "Expired" : "Inactive"} />;
    },
  }),
];

export function CouponsView() {
  const qc = useQueryClient();
  const lp = useListParams({ defaultSort: "-created_at", filters: ["active"] as const });
  const query = usePlatformList("coupons", lp.params as AdminCouponParams, adminApi.platform.coupons);
  const reload = useCallback(() => qc.invalidateQueries({ queryKey: adminKeys.platform("coupons") }), [qc]);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(blankCoupon); // stays while the panel slides out
  const [note, setNote] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [ask, question] = useConfirm();
  const save = useSave();
  const { reset } = save;

  const show = useCallback(
    (d: CouponDraft) => {
      reset();
      setDraft(d);
      setOpen(true);
    },
    [reset],
  );

  const remove = useCallback(
    async (c: AdminCoupon) => {
      if (!(await ask({ title: `Delete coupon ${c.code}?`, text: "A coupon that was already used is deactivated instead.", action: "Delete coupon", destructive: true }))) return;
      setFailure(null);
      try {
        const r = await adminApi.platform.deleteCoupon(c.id);
        setNote(r.deleted ? `${c.code} deleted.` : `${c.code} was used before, so it was deactivated instead of deleted.`);
        await reload();
      } catch (err) {
        setFailure(errorMessage(err));
      }
    },
    [ask, reload],
  );

  // Kept between renders: rebuilt cells would drop the button the focus goes back to when the panel closes.
  const columns = useMemo(
    () => [
      ...dataColumns,
      col.display({
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row: { original: c } }) => (
          <span className="inline-flex gap-1">
            <IconButton label={`Edit ${c.code}`} icon={Edit2} onClick={() => show(couponDraft(c))} />
            <IconButton label={`Delete ${c.code}`} icon={Trash} danger onClick={() => remove(c)} />
          </span>
        ),
        meta: { pin: "right", className: "w-px" },
      }),
    ],
    [show, remove],
  );

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const { input, errors } = couponInput(draft);
    if (!input) {
      save.setErrors(errors);
      return focusInvalid(form);
    }
    const id = draft.row?.id;
    if (!(await save.run(() => (id ? adminApi.platform.updateCoupon(id, input) : adminApi.platform.createCoupon(input))))) return focusInvalid(form);
    setOpen(false);
    await reload();
  }

  const set = <K extends keyof CouponDraft>(k: K) => (v: CouponDraft[K]) => setDraft((d) => ({ ...d, [k]: v, dirty: true }));

  const data = query.data;
  const { active = "" } = lp.filters;
  const { row } = draft;

  return (
    <>
      <AdminHeader title="Coupons">
        <Button icon={Add} onClick={() => show(blankCoupon)}>New coupon</Button>
      </AdminHeader>
      <AdminPage>
        {note && <InlineAlert live>{note}</InlineAlert>}
        {failure && <InlineAlert tone="error" live>{failure}</InlineAlert>}
        <Card compact className="flex flex-col gap-3">
          <TableToolbar
            search={<SearchInput value={lp.q} onChange={(q) => lp.set({ q })} label="Search coupons" placeholder="Search codes…" />}
            onClear={active ? () => lp.set({ q: undefined, active: undefined }) : undefined}
          >
            <FilterSelect
              id="coupon-active"
              label="Status"
              allLabel="All statuses"
              value={active}
              onChange={(on) => lp.set({ active: on })}
              options={[
                { value: "true", label: "Active" },
                { value: "false", label: "Inactive" },
              ]}
            />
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
          </TableToolbar>
          <DataTable
            columns={columns}
            data={data?.items}
            sort={lp.sort}
            onSort={(sort) => lp.set({ sort })}
            loading={query.isFetching}
            empty={active || lp.q ? "No coupons match these filters." : "No coupons yet."}
            error={query.isError ? errorMessage(query.error) : undefined}
            onRetry={() => query.refetch()}
            getRowId={(c) => c.id}
            caption="Coupons"
          />
          {data && <Pagination page={data.page} perPage={data.per_page} total={data.total} onPage={(page) => lp.set({ page })} onPerPage={(per_page) => lp.set({ per_page })} />}
        </Card>
      </AdminPage>

      <SidePanel
        open={open}
        onClose={() => setOpen(false)}
        title={row ? `Edit ${row.code}` : "New coupon"}
        formId="coupon-form"
        saveLabel={row ? "Save coupon" : "Create coupon"}
        pending={save.busy}
        dirty={draft.dirty}
      >
        <form id="coupon-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          {save.failure && <InlineAlert tone="error" live>{save.failure}</InlineAlert>}
          <TextField
            id="c-code"
            label="Code"
            value={draft.code}
            onChange={(v) => set("code")(v.toUpperCase())}
            error={save.errors.code}
            disabled={!!row}
            hint={row ? "Codes can't be changed." : "Letters, digits, - or _."}
          />
          <SelectField
            id="c-kind"
            label="Type"
            value={draft.kind}
            onChange={set("kind")}
            error={save.errors.kind}
            options={[
              { value: "percent", label: "Percent off" },
              { value: "fixed", label: "Amount off (USD)" },
            ]}
          />
          <TextField
            id="c-value"
            label={draft.kind === "percent" ? "Percent" : "Amount (USD)"}
            inputMode="decimal"
            value={draft.value}
            onChange={set("value")}
            error={save.errors.value}
            hint={draft.kind === "fixed" ? "Not accepted on carts in rupees." : undefined}
          />
          <TextField
            id="c-min"
            label="Minimum subtotal (USD)"
            optional
            inputMode="decimal"
            value={draft.min}
            onChange={set("min")}
            error={save.errors.min_subtotal_cents}
            hint="A coupon with a minimum is not accepted on carts in rupees."
          />
          <TextField
            id="c-max"
            label="Maximum uses"
            optional
            inputMode="numeric"
            value={draft.maxUses}
            onChange={set("maxUses")}
            error={save.errors.max_uses}
            hint={row ? `Used ${row.used_count} time${row.used_count === 1 ? "" : "s"} so far.` : "Empty means unlimited."}
          />
          <DateField id="c-expires" label="Expires after" optional value={draft.expires} onChange={set("expires")} error={save.errors.expires_at} />
          <Checkbox id="c-active" label="Active" checked={draft.active} onChange={set("active")} />
        </form>
      </SidePanel>
      {question}
    </>
  );
}
