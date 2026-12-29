"use client";

import { useQueryClient } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ds/button";
import { Card } from "@/components/ds/card";
import { DataTable, Pagination } from "@/components/ds/data-table";
import { TextField } from "@/components/ds/field";
import { Add, People } from "@/components/ds/icons";
import { InlineAlert } from "@/components/ds/inline-alert";
import { SidePanel } from "@/components/ds/side-panel";
import { SearchInput, TableToolbar } from "@/components/ds/table-toolbar";
import { adminApi, errorMessage } from "@/lib/api";
import { focusInvalid } from "@/lib/form";
import type { AdminOrganization } from "@/lib/types";
import { AdminHeader } from "./admin-shell";
import { AdminPage, SortSelect, shortDate, usePlatformList, useSave } from "./common";
import { useListParams } from "./list/use-list-params";
import { adminKeys } from "./query-keys";

const col = createColumnHelper<AdminOrganization>();
const columns = [
  col.accessor("name", {
    id: "name",
    header: "Organization",
    enableSorting: true,
    cell: (c) => (
      <>
        <span className="font-semibold text-heading">{c.getValue()}</span>
        <span className="block text-muted">{c.row.original.slug}</span>
      </>
    ),
  }),
  col.accessor("vendor_count", { header: "Vendors", meta: { align: "right", className: "tabular-nums" } }),
  col.accessor("member_count", { header: "Members", meta: { align: "right", className: "tabular-nums" } }),
  col.accessor("created_at", {
    id: "created_at",
    header: "Created",
    enableSorting: true,
    cell: (c) => shortDate.format(new Date(c.getValue())),
    meta: { descFirst: true, className: "tabular-nums" },
  }),
  col.display({
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    cell: ({ row: { original: o } }) =>
      o.first_vendor_id ? (
        <ButtonLink variant="secondary" size="sm" icon={People} href={`/admin/platform/v/${o.first_vendor_id}/members`} aria-label={`Members of ${o.name}`}>
          Members
        </ButtonLink>
      ) : (
        <Button variant="secondary" size="sm" icon={People} disabled title="Add a vendor first" aria-label={`Members of ${o.name}`}>
          Members
        </Button>
      ),
    meta: { pin: "right", className: "w-px" },
  }),
];

export function OrgsView() {
  const qc = useQueryClient();
  const lp = useListParams({ defaultSort: "name" });
  const query = usePlatformList("orgs", lp.params, adminApi.platform.orgs);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const save = useSave();

  function create() {
    save.reset();
    setName("");
    setCreating(true);
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (!(await save.run(() => adminApi.platform.createOrg(name.trim())))) return focusInvalid(form);
    setCreating(false);
    // Every org list (and the org choices in forms) picks it up.
    await qc.invalidateQueries({ queryKey: adminKeys.platform("orgs") });
  }

  const data = query.data;
  return (
    <>
      <AdminHeader title="Organizations">
        <Button icon={Add} onClick={create}>New organization</Button>
      </AdminHeader>
      <AdminPage>
        <Card compact className="flex flex-col gap-3">
          <TableToolbar
            search={<SearchInput value={lp.q} onChange={(q) => lp.set({ q })} label="Search organizations" placeholder="Search organizations…" />}
            end={
              <SortSelect
                id="org-sort"
                lp={lp}
                options={[
                  { value: "name", label: "Name A–Z" },
                  { value: "-created_at", label: "Newest first" },
                ]}
              />
            }
          />
          <DataTable
            columns={columns}
            data={data?.items}
            sort={lp.sort}
            onSort={(sort) => lp.set({ sort })}
            loading={query.isFetching}
            empty={lp.q ? `No organizations matching “${lp.q}”.` : "No organizations yet."}
            error={query.isError ? errorMessage(query.error) : undefined}
            onRetry={() => query.refetch()}
            getRowId={(o) => o.id}
            caption="Organizations"
          />
          {data && <Pagination page={data.page} perPage={data.per_page} total={data.total} onPage={(page) => lp.set({ page })} onPerPage={(per_page) => lp.set({ per_page })} />}
        </Card>
      </AdminPage>

      <SidePanel open={creating} onClose={() => setCreating(false)} title="New organization" formId="org-form" saveLabel="Create organization" pending={save.busy} dirty={!!name}>
        <form id="org-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          {save.failure && <InlineAlert tone="error" live>{save.failure}</InlineAlert>}
          <TextField id="org-name" label="Name" value={name} onChange={setName} error={save.errors.name} />
          <p className="text-muted">Next: add its vendors, then invite an owner from Members.</p>
        </form>
      </SidePanel>
    </>
  );
}
