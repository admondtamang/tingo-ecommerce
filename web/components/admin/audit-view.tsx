"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useMemo } from "react";
import { Button } from "@/components/ds/button";
import { Card } from "@/components/ds/card";
import { DataTable } from "@/components/ds/data-table";
import { DateRangeFilter } from "@/components/ds/date-picker";
import { FilterSelect, SearchInput, TableToolbar } from "@/components/ds/table-toolbar";
import { adminApi, errorMessage } from "@/lib/api";
import type { AdminAuditParams, AdminAuditRow } from "@/lib/types";
import { AdminHeader } from "./admin-shell";
import { AdminPage, OnOffBadge } from "./common";
import { useListParams } from "./list/use-list-params";
import { adminKeys } from "./query-keys";
import { VendorFilter } from "./vendor-filter";

const auditTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function auditAction(r: AdminAuditRow): string {
  if (r.action === "act.start") return "Started acting";
  if (r.action === "act.exit") return "Stopped acting";
  return `${r.method} ${r.route.replace("/admin/vendors/:vendor", "") || "/"}`;
}

const col = createColumnHelper<AdminAuditRow>();
const columns = [
  col.accessor("created_at", { header: "When", cell: (c) => auditTime.format(new Date(c.getValue())), meta: { className: "tabular-nums" } }),
  col.accessor("actor_email", { header: "Who" }),
  col.accessor("vendor_name", { header: "Vendor", cell: (c) => c.getValue() || "—" }),
  col.display({
    id: "action",
    header: "Action",
    cell: (c) => {
      const r = c.row.original;
      return (
        <>
          <span className={r.action === "request" ? "font-mono" : "font-semibold text-heading"}>{auditAction(r)}</span>
          {r.action === "request" && <span className="block text-body-2 break-all text-muted">{r.path}</span>}
        </>
      );
    },
    meta: { className: "whitespace-normal" },
  }),
  col.accessor("status", {
    header: "Result",
    cell: (c) => (c.row.original.action === "request" ? <OnOffBadge on={c.getValue() < 400} yes={String(c.getValue())} no={String(c.getValue())} /> : "—"),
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
  const { vendor_id = "", action = "", failed = "", from = "", to = "" } = lp.filters;
  const filtered = Object.keys(lp.filters).length > 0;

  return (
    <>
      <AdminHeader title="Audit log" />
      <AdminPage>
        <p className="max-w-3xl text-muted">
          Every change a super admin makes, including ones that were refused, and when they start and stop acting as a
          vendor.
        </p>
        <Card compact className="flex flex-col gap-3">
          <TableToolbar
            search={<SearchInput value={lp.q} onChange={(q) => lp.set({ q })} label="Search by admin email" placeholder="Admin email…" />}
            onClear={filtered ? () => lp.set({ q: undefined, vendor_id: undefined, action: undefined, failed: undefined, from: undefined, to: undefined }) : undefined}
          >
            <VendorFilter value={vendor_id} onChange={(id) => lp.set({ vendor_id: id })} />
            <FilterSelect
              id="audit-action"
              label="Action"
              allLabel="All actions"
              value={action}
              onChange={(a) => lp.set({ action: a })}
              options={[
                { value: "request", label: "Changes" },
                { value: "act.start", label: "Started acting" },
                { value: "act.exit", label: "Stopped acting" },
              ]}
            />
            <FilterSelect
              id="audit-failed"
              label="Result"
              allLabel="All results"
              value={failed}
              onChange={(f) => lp.set({ failed: f })}
              options={[
                { value: "true", label: "Refused" },
                { value: "false", label: "Succeeded" },
              ]}
            />
            <DateRangeFilter label="When" from={from} to={to} onChange={(days) => lp.set(days)} />
          </TableToolbar>
          <DataTable
            columns={columns}
            data={rows}
            loading={query.isFetching && !query.isFetchingNextPage}
            empty={filtered || lp.q ? "Nothing matches these filters." : "Nothing logged yet."}
            error={query.isError ? errorMessage(query.error) : undefined}
            onRetry={() => query.refetch()}
            getRowId={(r) => String(r.id)}
            minWidth={860}
            caption="Audit log"
          />
          {query.hasNextPage && (
            <Button variant="secondary" className="self-center" onClick={() => query.fetchNextPage()} pending={query.isFetchingNextPage}>
              Load older entries
            </Button>
          )}
        </Card>
      </AdminPage>
    </>
  );
}
