"use client";

import { useQueryClient } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useCallback, useMemo, useState } from "react";
import { Button, IconButton } from "@/components/ds/button";
import { Card } from "@/components/ds/card";
import { Checkbox } from "@/components/ds/choice";
import { ComboboxField } from "@/components/ds/combobox";
import { DataTable, Pagination } from "@/components/ds/data-table";
import { TextField } from "@/components/ds/field";
import { Add, Edit2, Eye } from "@/components/ds/icons";
import { InlineAlert } from "@/components/ds/inline-alert";
import { SelectField } from "@/components/ds/select";
import { SidePanel } from "@/components/ds/side-panel";
import { FilterSelect, SearchInput, TableToolbar } from "@/components/ds/table-toolbar";
import { Tooltip } from "@/components/ds/tooltip";
import { adminApi, errorMessage } from "@/lib/api";
import { focusInvalid } from "@/lib/form";
import type { AdminVendor, AdminVendorInput, AdminVendorParams } from "@/lib/types";
import { AdminHeader, useActAs } from "./admin-shell";
import { AdminPage, OnOffBadge, SortSelect, usePlatformList, useSave } from "./common";
import { useListParams } from "./list/use-list-params";
import { adminKeys } from "./query-keys";
import { useOrgOptions } from "./vendor-filter";

/** What is in the panel. Without a `row` it adds a vendor. */
type Draft = { row?: AdminVendor; v: AdminVendorInput; commission: string; dirty?: boolean };

const blankDraft = (orgId = ""): Draft => ({
  commission: "10",
  v: { org_id: orgId, name: "", location: "", notification_email: "", cod_enabled: true, commission_bps: 1000, dispatch_sla: "48h", active: true },
});

const col = createColumnHelper<AdminVendor>();
const dataColumns = [
  col.accessor("name", {
    id: "name",
    header: "Vendor",
    enableSorting: true,
    cell: (c) => (
      <>
        <span className="font-semibold text-heading">{c.getValue()}</span>
        <span className="block text-muted">{c.row.original.location || "—"}</span>
      </>
    ),
  }),
  col.accessor("org_name", { id: "org", header: "Organization", enableSorting: true }),
  col.accessor("notification_email", { header: "Notifications", cell: (c) => c.getValue() ?? <span className="text-muted">Off</span> }),
  col.accessor("product_count", { id: "products", header: "Products", enableSorting: true, meta: { align: "right", descFirst: true, className: "tabular-nums" } }),
  col.accessor("commission_bps", {
    header: "Commission",
    cell: (c) => `${(c.getValue() / 100).toFixed(c.getValue() % 100 ? 2 : 0)}%`,
    meta: { align: "right", className: "tabular-nums" },
  }),
  col.accessor("active", { header: "Status", cell: (c) => <OnOffBadge on={c.getValue()} yes="Active" no="Inactive" /> }),
];

export function VendorsView() {
  const qc = useQueryClient();
  const lp = useListParams({ defaultSort: "org", filters: ["org_id", "active"] as const });
  const query = usePlatformList("vendors", lp.params as AdminVendorParams, adminApi.platform.vendors);
  const orgs = useOrgOptions();
  const orgOptions = (orgs.data ?? []).map((o) => ({ value: o.id, label: o.name }));
  const actAs = useActAs();
  const [actFailure, setActFailure] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(blankDraft); // stays while the panel slides out
  const save = useSave();
  const { reset } = save;

  const show = useCallback(
    (d: Draft) => {
      reset();
      setDraft(d);
      setOpen(true);
    },
    [reset],
  );

  // Kept between renders: rebuilt cells would drop the button the focus goes back to when the panel closes.
  const columns = useMemo(
    () => [
      ...dataColumns,
      col.display({
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row: { original: v } }) => (
          <span className="inline-flex items-center gap-1">
            <Tooltip content={`Use ${v.name}'s screens as its owner. Changes are logged.`}>
              <Button variant="secondary" size="sm" icon={Eye} aria-label={`Act as ${v.name}`} onClick={() => actAs(v.id).catch((err) => setActFailure(errorMessage(err)))}>
                Act as
              </Button>
            </Tooltip>
            <IconButton
              label={`Edit ${v.name}`}
              icon={Edit2}
              onClick={() =>
                show({
                  row: v,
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
                })
              }
            />
          </span>
        ),
        meta: { pin: "right", className: "w-px" },
      }),
    ],
    [actAs, show],
  );

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const { row, commission, v } = draft;
    const pct = Number(commission);
    if (!/^\d+(\.\d{1,2})?$/.test(commission.trim()) || pct > 100) {
      save.setErrors({ commission_bps: "Enter a percentage from 0 to 100." });
      return focusInvalid(form);
    }
    const input = { ...v, commission_bps: Math.round(pct * 100) };
    if (!(await save.run(() => (row ? adminApi.platform.updateVendor(row.id, input) : adminApi.platform.createVendor(input))))) return focusInvalid(form);
    setOpen(false);
    // Vendor names and counts show on many screens.
    await qc.invalidateQueries({ queryKey: adminKeys.all });
  }

  const set = <K extends keyof AdminVendorInput>(k: K) => (val: AdminVendorInput[K]) => setDraft((d) => ({ ...d, v: { ...d.v, [k]: val }, dirty: true }));

  const data = query.data;
  const { org_id = "", active = "" } = lp.filters;
  const filtered = !!(org_id || active);
  const { row, v } = draft;

  return (
    <>
      <AdminHeader title="Vendors">
        <Button icon={Add} onClick={() => show(blankDraft(org_id || orgs.data?.[0]?.id))} disabled={!orgs.data?.length}>New vendor</Button>
      </AdminHeader>
      <AdminPage>
        {actFailure && <InlineAlert tone="error" live>{actFailure}</InlineAlert>}
        <Card compact className="flex flex-col gap-3">
          <TableToolbar
            search={<SearchInput value={lp.q} onChange={(q) => lp.set({ q })} label="Search vendors" placeholder="Search vendors…" />}
            onClear={filtered ? () => lp.set({ q: undefined, org_id: undefined, active: undefined }) : undefined}
          >
            <FilterSelect id="vendor-org" label="Organization" allLabel="All organizations" value={org_id} onChange={(id) => lp.set({ org_id: id })} options={orgOptions} />
            <FilterSelect
              id="vendor-active"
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
              id="vendor-sort"
              lp={lp}
              options={[
                { value: "org", label: "Organization A–Z" },
                { value: "name", label: "Name A–Z" },
                { value: "-products", label: "Most products" },
                { value: "-created_at", label: "Newest first" },
              ]}
            />
          </TableToolbar>
          <DataTable
            columns={columns}
            data={data?.items}
            sort={lp.sort}
            onSort={(sort) => lp.set({ sort })}
            loading={query.isFetching}
            empty={filtered || lp.q ? "No vendors match these filters." : "No vendors yet."}
            error={query.isError ? errorMessage(query.error) : undefined}
            onRetry={() => query.refetch()}
            getRowId={(x) => x.id}
            minWidth={960}
            caption="Vendors"
          />
          {data && <Pagination page={data.page} perPage={data.per_page} total={data.total} onPage={(page) => lp.set({ page })} onPerPage={(per_page) => lp.set({ per_page })} />}
        </Card>
      </AdminPage>

      <SidePanel
        open={open}
        onClose={() => setOpen(false)}
        title={row ? `Edit ${row.name}` : "New vendor"}
        formId="vendor-form"
        saveLabel={row ? "Save vendor" : "Create vendor"}
        pending={save.busy}
        dirty={draft.dirty}
      >
        <form id="vendor-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          {save.failure && <InlineAlert tone="error" live>{save.failure}</InlineAlert>}
          {!row && <ComboboxField id="v-org" label="Organization" search="Search organizations" value={v.org_id ?? ""} onChange={set("org_id")} error={save.errors.org_id} options={orgOptions} />}
          <TextField id="v-name" label="Name" value={v.name} onChange={set("name")} error={save.errors.name} />
          <TextField id="v-location" label="Location" optional value={v.location} onChange={set("location")} error={save.errors.location} />
          <TextField
            id="v-email"
            label="Order notification email"
            optional
            type="email"
            value={v.notification_email}
            onChange={set("notification_email")}
            error={save.errors.notification_email}
            hint="Leave empty to send no vendor emails."
          />
          <TextField
            id="v-commission"
            label="Commission (%)"
            inputMode="decimal"
            value={draft.commission}
            onChange={(commission) => setDraft((d) => ({ ...d, commission, dirty: true }))}
            error={save.errors.commission_bps}
          />
          <SelectField
            id="v-sla"
            label="Dispatch time"
            value={v.dispatch_sla}
            onChange={set("dispatch_sla")}
            error={save.errors.dispatch_sla}
            options={[
              { value: "24h", label: "Within 24 hours" },
              { value: "48h", label: "Within 48 hours" },
              { value: "3-5d", label: "3–5 days" },
            ]}
          />
          <Checkbox id="v-cod" label="Cash on Delivery enabled" checked={v.cod_enabled} onChange={set("cod_enabled")} />
          {row && <Checkbox id="v-active" label="Active (products on the store)" checked={v.active} onChange={set("active")} />}
        </form>
      </SidePanel>
    </>
  );
}
