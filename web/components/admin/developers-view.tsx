"use client";

import { useQueryClient } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { useEffect, useState } from "react";
import { Check as CheckIcon, Copy, Plus } from "lucide-react";
import { adminApi, errorMessage } from "@/lib/api";
import type { AdminApiClient, AdminApiClientInput } from "@/lib/types";
import { FieldNote, TextField } from "../form";
import { Notice, cls } from "../ui";
import { AdminHeader } from "./admin-shell";
import { DataTable, Pagination } from "./list/data-table";
import { SearchInput } from "./list/search-input";
import { useListParams } from "./list/use-list-params";
import { Check, EditButton, Panel, Pill, SortSelect, shortDate, smallPrimary, usePlatformList, useSave } from "./platform-views";
import { adminKeys } from "./query-keys";

const guideUrl = "https://github.com/admondtamang/tingo-ecommerce/blob/main/docs/integration.md";

// ── List cells ───────────────────────────────────────────────────────

function WebsiteName({ w }: { w: AdminApiClient }) {
  return (
    <>
      <span className="block font-semibold">{w.name}</span>
      {w.origins.map((o) => (
        <span key={o} className="block text-body-sm text-on-surface-variant break-all">
          {o}
        </span>
      ))}
      {w.origins.length === 0 && <span className="block text-body-sm text-on-surface-variant">No addresses, only a server calls</span>}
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

  const Icon = state === "copied" ? CheckIcon : Copy;
  return (
    <>
      <span className="flex items-center gap-3">
        <span className="font-mono text-mono-md break-all">{w.key}</span>
        <button type="button" onClick={copy} className={`${cls.btnSecondary.replace("px-4 h-10", "px-3 h-9")} w-24 shrink-0`}>
          <Icon className="size-4" aria-hidden="true" />
          {state === "copied" ? "Copied" : "Copy"}
          <span className="sr-only"> the key of {w.name}</span>
        </button>
      </span>
      <span role="status" className={state === "failed" ? "block mt-1 font-body text-body-sm text-error" : "sr-only"}>
        {state === "copied" && "Copied"}
        {state === "failed" && "Your browser didn't allow copying. Select the key and copy it."}
      </span>
    </>
  );
}

function emailsOn(w: AdminApiClient): string {
  return [w.email_customer && "Customer", w.email_vendor && "Vendors"].filter(Boolean).join(", ") || "None";
}

const websiteCol = createColumnHelper<AdminApiClient>();
const websiteColumns = [
  websiteCol.accessor("name", { id: "name", header: "Website", enableSorting: true, cell: (c) => <WebsiteName w={c.row.original} /> }),
  websiteCol.accessor("key", { header: "Key", cell: (c) => <WebsiteKey w={c.row.original} /> }),
  websiteCol.display({ id: "emails", header: "Order emails", cell: (c) => emailsOn(c.row.original) }),
  websiteCol.accessor("active", { header: "Status", cell: (c) => <Pill on={c.getValue()} yes="On" no="Off" /> }),
  websiteCol.accessor("created_at", {
    id: "created_at",
    header: "Created",
    enableSorting: true,
    cell: (c) => shortDate.format(new Date(c.getValue())),
    meta: { descFirst: true, className: "whitespace-nowrap tabular-nums" },
  }),
];

// ── Form ─────────────────────────────────────────────────────────────

/** Adds a website, or changes `w`. */
function WebsiteForm({ w, onSaved }: { w?: AdminApiClient; onSaved: (w: AdminApiClient) => void }) {
  const [d, setD] = useState({
    name: w?.name ?? "",
    origins: w?.origins.join("\n") ?? "",
    order_url: w?.order_url ?? "",
    email_customer: w?.email_customer ?? true,
    email_vendor: w?.email_vendor ?? true,
    active: w?.active ?? true,
  });
  const save = useSave();
  const set = <K extends keyof typeof d>(k: K) => (v: (typeof d)[K]) => setD((x) => ({ ...x, [k]: v }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const input: AdminApiClientInput = {
      ...d,
      name: d.name.trim(),
      origins: d.origins.split("\n").map((o) => o.trim()).filter(Boolean),
      order_url: d.order_url.trim(),
    };
    await save.run(async () => onSaved(await (w ? adminApi.platform.updateApiClient(w.id, input) : adminApi.platform.createApiClient(input))));
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4 max-w-2xl">
      <TextField id="web-name" label="Name" value={d.name} onChange={set("name")} error={save.errors.name} />
      <div>
        <label htmlFor="web-origins" className={cls.label}>
          Allowed addresses <span className="font-normal text-on-surface-variant">(optional)</span>
        </label>
        <textarea
          id="web-origins"
          value={d.origins}
          onChange={(e) => set("origins")(e.target.value)}
          rows={3}
          spellCheck={false}
          autoCapitalize="none"
          aria-invalid={!!save.errors.origins}
          aria-describedby={save.errors.origins ? "web-origins-err" : "web-origins-hint"}
          className={`${cls.input} h-auto py-3`}
        />
        <FieldNote
          id="web-origins"
          error={save.errors.origins}
          hint="One per line, like https://shop.example. Browsers can only call from these. Leave empty if only a server calls."
        />
      </div>
      <TextField
        id="web-order-url"
        label="Order page"
        optional
        type="url"
        value={d.order_url}
        onChange={set("order_url")}
        error={save.errors.order_url}
        hint="Where a customer sees an order on that website, with {number} in it, like https://shop.example/orders/{number}. The email's 'View your order' button opens it; without it the button is left out."
      />
      <fieldset className="flex flex-col gap-2">
        <legend className={cls.label}>Order emails</legend>
        <div>
          <Check
            id="web-email-customer"
            label="Email the customer about their order"
            checked={d.email_customer}
            onChange={set("email_customer")}
            describedBy="web-email-customer-hint"
          />
          <FieldNote id="web-email-customer" hint="The confirmation, and when a package is on its way or cancelled." />
        </div>
        <div>
          <Check
            id="web-email-vendor"
            label="Email the vendors about a new order"
            checked={d.email_vendor}
            onChange={set("email_vendor")}
            describedBy={d.email_vendor ? undefined : "web-email-vendor-hint"}
          />
          {!d.email_vendor && <FieldNote id="web-email-vendor" hint="Vendors will only see these orders in their admin." />}
        </div>
      </fieldset>
      <div>
        <Check id="web-active" label="Website is on" checked={d.active} onChange={set("active")} describedBy={d.active ? undefined : "web-active-hint"} />
        {!d.active && <FieldNote id="web-active" hint="While it is off, its requests are refused." />}
      </div>
      {save.failure && <Notice>{save.failure}</Notice>}
      <button type="submit" className={`${smallPrimary} self-start`} disabled={save.busy}>
        {save.busy ? "Saving…" : w ? "Save website" : "Add website"}
      </button>
    </form>
  );
}

// ── Page ─────────────────────────────────────────────────────────────

/** Super admin: the other websites that may sell TINGO's products through the API. */
export function DevelopersView() {
  const qc = useQueryClient();
  const lp = useListParams({ defaultSort: "-created_at" });
  const query = usePlatformList("api-clients", lp.params, adminApi.platform.apiClients);
  const [editing, setEditing] = useState<AdminApiClient | "new" | null>(null);
  const [created, setCreated] = useState<AdminApiClient | null>(null);

  function open(w: AdminApiClient | "new") {
    setCreated(null);
    setEditing(w);
  }

  function saved(w: AdminApiClient) {
    if (editing === "new") setCreated(w);
    setEditing(null);
    void qc.invalidateQueries({ queryKey: adminKeys.platform("api-clients") });
  }

  // Only the actions are rebuilt each render: a rebuilt key cell would lose its "Copied".
  const columns = [
    ...websiteColumns,
    websiteCol.display({
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      cell: (c) => <EditButton label={`Edit ${c.row.original.name}`} onClick={() => open(c.row.original)} />,
      meta: { align: "right" },
    }),
  ];
  const data = query.data;

  return (
    <>
      <AdminHeader title="Developer settings">
        {!editing && (
          <button type="button" className={`${smallPrimary} shrink-0`} onClick={() => open("new")}>
            <Plus className="size-[18px] max-sm:hidden" aria-hidden="true" />
            Add website
          </button>
        )}
      </AdminHeader>
      <div className="p-4 md:p-8 flex flex-col gap-4">
        <p className="font-body text-body-md text-on-surface-variant max-w-2xl">
          Other websites can sell TINGO&apos;s products through our API. Their developers start with the{" "}
          <a href={guideUrl} target="_blank" rel="noreferrer" className="underline font-semibold text-on-surface">
            developer guide
          </a>
          .
        </p>
        {editing && (
          <Panel title={editing === "new" ? "Add website" : `Edit ${editing.name}`} onClose={() => setEditing(null)}>
            <WebsiteForm key={editing === "new" ? "new" : editing.id} w={editing === "new" ? undefined : editing} onSaved={saved} />
          </Panel>
        )}
        {created && (
          <Panel title={`The key for ${created.name}`} onClose={() => setCreated(null)}>
            <WebsiteKey w={created} />
            <Notice tone="info">Give this key to the website&apos;s developer. It is an ID that can be public, not a password.</Notice>
          </Panel>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <SearchInput value={lp.q} onChange={(q) => lp.set({ q })} label="Search websites" placeholder="Name or address…" className="w-full sm:w-72" />
          <SortSelect
            id="website-sort"
            lp={lp}
            options={[
              { value: "-created_at", label: "Newest first" },
              { value: "name", label: "Name A–Z" },
            ]}
          />
        </div>
        {query.isError && <Notice>{errorMessage(query.error)}</Notice>}
        <DataTable
          columns={columns}
          data={data?.items}
          sort={lp.sort}
          onSort={(sort) => lp.set({ sort })}
          loading={query.isFetching}
          empty={lp.q ? `No websites matching “${lp.q}”.` : "No websites yet. Add one for each website that should sell TINGO's products with its own cart and checkout."}
          getRowId={(w) => w.id}
          minWidth={960}
          caption="Websites"
          card={(w) => (
            <div className={`${cls.card} p-4 flex flex-col gap-3 font-body text-body-md`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <WebsiteName w={w} />
                </div>
                <EditButton label={`Edit ${w.name}`} onClick={() => open(w)} />
              </div>
              <div>
                <WebsiteKey w={w} />
              </div>
              <div className="flex items-center justify-between gap-2 text-body-sm">
                <span>Order emails: {emailsOn(w)}</span>
                <Pill on={w.active} yes="On" no="Off" />
              </div>
            </div>
          )}
        />
        {data && <Pagination page={data.page} perPage={data.per_page} total={data.total} onPage={(page) => lp.set({ page })} onPerPage={(per_page) => lp.set({ per_page })} />}
      </div>
    </>
  );
}
