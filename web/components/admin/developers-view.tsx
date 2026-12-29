"use client";

import { useQueryClient } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, IconButton } from "@/components/ds/button";
import { Card } from "@/components/ds/card";
import { Checkbox } from "@/components/ds/choice";
import { DataTable, Pagination } from "@/components/ds/data-table";
import { Dialog } from "@/components/ds/dialog";
import { TextArea, TextField } from "@/components/ds/field";
import { Add, Copy, Edit2, Key, TickCircle } from "@/components/ds/icons";
import { InlineAlert } from "@/components/ds/inline-alert";
import { SidePanel } from "@/components/ds/side-panel";
import { SearchInput, TableToolbar } from "@/components/ds/table-toolbar";
import { adminApi, errorMessage } from "@/lib/api";
import { focusInvalid } from "@/lib/form";
import type { AdminApiClient, AdminApiClientInput } from "@/lib/types";
import { AdminHeader } from "./admin-shell";
import { AdminPage, ListBox, OnOffBadge, SortSelect, shortDate, usePlatformList, useSave } from "./common";
import { useListParams } from "./list/use-list-params";
import { adminKeys } from "./query-keys";

const guideUrl = "https://github.com/admondtamang/tingo-ecommerce/blob/main/docs/integration.md";

// ── List cells ───────────────────────────────────────────────────────

function WebsiteName({ w }: { w: AdminApiClient }) {
  return (
    <>
      <span className="block font-semibold text-heading">{w.name}</span>
      {w.origins.map((o) => (
        <span key={o} className="block break-all text-muted">
          {o}
        </span>
      ))}
      {w.origins.length === 0 && <span className="block text-muted">No addresses, only a server calls</span>}
    </>
  );
}

/** The key with a copy button. It says "Copied" only once the browser has copied it. */
function WebsiteKey({ w }: { w: AdminApiClient }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state !== "copied") return;
    const t = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(t);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(w.key);
      setState("copied");
    } catch {
      setState("failed");
    }
  }

  return (
    <>
      <span className="flex items-center gap-3">
        <span className="font-mono break-all">{w.key}</span>
        <Button variant="secondary" size="sm" icon={state === "copied" ? TickCircle : Copy} onClick={copy} className="w-26">
          {state === "copied" ? "Copied" : "Copy"}
          <span className="sr-only"> the key of {w.name}</span>
        </Button>
      </span>
      <span role="status" className={state === "failed" ? "mt-1 block text-error" : "sr-only"}>
        {state === "copied" && "Copied"}
        {state === "failed" && "Your browser didn't allow copying. Select the key and copy it."}
      </span>
    </>
  );
}

function emailsOn(w: AdminApiClient): string {
  return [w.email_customer && "Customer", w.email_vendor && "Vendors"].filter(Boolean).join(", ") || "None";
}

const col = createColumnHelper<AdminApiClient>();
const dataColumns = [
  col.accessor("name", { id: "name", header: "Website", enableSorting: true, cell: (c) => <WebsiteName w={c.row.original} /> }),
  col.accessor("key", { header: "Key", cell: (c) => <WebsiteKey w={c.row.original} /> }),
  col.display({ id: "emails", header: "Order emails", cell: (c) => emailsOn(c.row.original) }),
  col.accessor("active", { header: "Status", cell: (c) => <OnOffBadge on={c.getValue()} yes="On" no="Off" /> }),
  col.accessor("created_at", {
    id: "created_at",
    header: "Created",
    enableSorting: true,
    cell: (c) => shortDate.format(new Date(c.getValue())),
    meta: { descFirst: true, className: "tabular-nums" },
  }),
];

// ── Form ─────────────────────────────────────────────────────────────

/** What is in the panel. Without a `row` it adds a website. `origins` has one address per line. */
type Draft = Omit<AdminApiClientInput, "origins"> & { row?: AdminApiClient; origins: string; dirty?: boolean };

const websiteDraft = (w?: AdminApiClient): Draft => ({
  row: w,
  name: w?.name ?? "",
  origins: w?.origins.join("\n") ?? "",
  order_url: w?.order_url ?? "",
  email_customer: w?.email_customer ?? true,
  email_vendor: w?.email_vendor ?? true,
  active: w?.active ?? true,
});

// ── Page ─────────────────────────────────────────────────────────────

/** Super admin: the other websites that may sell TINGO's products through the API. */
export function DevelopersView() {
  const qc = useQueryClient();
  const lp = useListParams({ defaultSort: "-created_at" });
  const query = usePlatformList("api-clients", lp.params, adminApi.platform.apiClients);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => websiteDraft()); // stays while the panel slides out
  const [created, setCreated] = useState<{ open: boolean; w?: AdminApiClient }>({ open: false });
  const save = useSave();
  const { reset } = save;

  const show = useCallback(
    (w?: AdminApiClient) => {
      reset();
      setDraft(websiteDraft(w));
      setOpen(true);
    },
    [reset],
  );

  // Kept between renders: rebuilt cells would lose "Copied", and the button the focus goes back to when the panel closes.
  const columns = useMemo(
    () => [
      ...dataColumns,
      col.display({
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: (c) => <IconButton label={`Edit ${c.row.original.name}`} icon={Edit2} onClick={() => show(c.row.original)} />,
        meta: { pin: "right", className: "w-px" },
      }),
    ],
    [show],
  );

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const { row } = draft;
    const input: AdminApiClientInput = {
      name: draft.name.trim(),
      origins: draft.origins.split("\n").map((o) => o.trim()).filter(Boolean),
      order_url: draft.order_url.trim(),
      email_customer: draft.email_customer,
      email_vendor: draft.email_vendor,
      active: draft.active,
    };
    const ok = await save.run(async () => {
      if (row) await adminApi.platform.updateApiClient(row.id, input);
      else setCreated({ open: true, w: await adminApi.platform.createApiClient(input) });
    });
    if (!ok) return focusInvalid(form);
    setOpen(false);
    await qc.invalidateQueries({ queryKey: adminKeys.platform("api-clients") });
  }

  const set = <K extends keyof Draft>(k: K) => (v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v, dirty: true }));
  const data = query.data;
  const { row } = draft;

  return (
    <>
      <AdminHeader title="Developer settings">
        <Button icon={Add} onClick={() => show()}>Add website</Button>
      </AdminHeader>
      <AdminPage>
        <p className="max-w-3xl text-muted">
          Other websites can sell TINGO&apos;s products through our API. Their developers start with the{" "}
          <a href={guideUrl} target="_blank" rel="noreferrer" className="rounded-xs text-link underline underline-offset-5 focus-ring">
            developer guide
          </a>
          .
        </p>
        <ListBox>
          <TableToolbar
            search={<SearchInput value={lp.q} onChange={(q) => lp.set({ q })} label="Search websites" placeholder="Name or address…" />}
            end={
              <SortSelect
                id="website-sort"
                lp={lp}
                options={[
                  { value: "-created_at", label: "Newest first" },
                  { value: "name", label: "Name A–Z" },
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
            empty={lp.q ? `No websites matching “${lp.q}”.` : "No websites yet. Add one for each website that should sell TINGO's products with its own cart and checkout."}
            error={query.isError ? errorMessage(query.error) : undefined}
            onRetry={() => query.refetch()}
            getRowId={(w) => w.id}
            minWidth={960}
            caption="Websites"
            card={(w) => (
              <Card compact className="flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <WebsiteName w={w} />
                  </div>
                  <IconButton label={`Edit ${w.name}`} icon={Edit2} onClick={() => show(w)} />
                </div>
                <div>
                  <WebsiteKey w={w} />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Order emails: {emailsOn(w)}</span>
                  <OnOffBadge on={w.active} yes="On" no="Off" />
                </div>
              </Card>
            )}
          />
          {data && <Pagination page={data.page} perPage={data.per_page} total={data.total} onPage={(page) => lp.set({ page })} onPerPage={(per_page) => lp.set({ per_page })} />}
        </ListBox>
      </AdminPage>

      <SidePanel
        open={open}
        onClose={() => setOpen(false)}
        title={row ? `Edit ${row.name}` : "Add website"}
        formId="website-form"
        saveLabel={row ? "Save website" : "Add website"}
        pending={save.busy}
        dirty={draft.dirty}
      >
        <form id="website-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          {save.failure && <InlineAlert tone="error" live>{save.failure}</InlineAlert>}
          <TextField id="web-name" label="Name" value={draft.name} onChange={set("name")} error={save.errors.name} />
          <TextArea
            id="web-origins"
            label="Allowed addresses"
            optional
            value={draft.origins}
            onChange={set("origins")}
            spellCheck={false}
            autoCapitalize="none"
            error={save.errors.origins}
            hint="One per line, like https://shop.example. Browsers can only call from these. Leave empty if only a server calls."
          />
          <TextField
            id="web-order-url"
            label="Order page"
            optional
            type="url"
            value={draft.order_url}
            onChange={set("order_url")}
            error={save.errors.order_url}
            hint="Where a customer sees an order on that website, with {number} in it, like https://shop.example/orders/{number}. The email's 'View your order' button opens it; without it the button is left out."
          />
          <fieldset className="flex flex-col items-start gap-3">
            <legend className="mb-2 text-subtitle">Order emails</legend>
            <Checkbox
              id="web-email-customer"
              label="Email the customer about their order"
              hint="The confirmation, and when a package is on its way or cancelled."
              checked={draft.email_customer}
              onChange={set("email_customer")}
            />
            <Checkbox
              id="web-email-vendor"
              label="Email the vendors about a new order"
              hint={!draft.email_vendor && "Vendors will only see these orders in their admin."}
              checked={draft.email_vendor}
              onChange={set("email_vendor")}
            />
          </fieldset>
          <Checkbox id="web-active" label="Website is on" hint={!draft.active && "While it is off, its requests are refused."} checked={draft.active} onChange={set("active")} />
        </form>
      </SidePanel>

      <Dialog
        open={created.open}
        onClose={() => setCreated((c) => ({ ...c, open: false }))}
        icon={Key}
        title={`The key for ${created.w?.name}`}
        description="Give this key to the website's developer. It is an ID that can be public, not a password."
        actions={<Button onClick={() => setCreated((c) => ({ ...c, open: false }))}>Done</Button>}
      >
        {created.w && <WebsiteKey w={created.w} />}
      </Dialog>
    </>
  );
}
