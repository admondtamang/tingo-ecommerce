"use client";

import { createColumnHelper } from "@tanstack/react-table";
import { Suspense, useState } from "react";
import { Accordion } from "@/components/ds/accordion";
import { Badge, type BadgeVariant } from "@/components/ds/badge";
import { Button, IconButton } from "@/components/ds/button";
import { ColorScale } from "@/components/ds/color-scale";
import { DataTable, Pagination, tableAction } from "@/components/ds/data-table";
import { DropdownMenu } from "@/components/ds/dropdown-menu";
import { Add, ArchiveBox, Edit2, Eye, Trash } from "@/components/ds/icons";
import { Progress } from "@/components/ds/progress";
import { ScrollArea } from "@/components/ds/scroll-area";
import { TabPill } from "@/components/ds/tab-pill";
import { FilterSelect, SearchInput, TableToolbar } from "@/components/ds/table-toolbar";
import { LinkTabs, Tabs } from "@/components/ds/tabs";
import { COUNTRIES } from "@/lib/countries";
import { Demo } from "./demo";

type Person = { id: string; name: string; email: string; role: string; status: string; country: string; orders: number };

const people: Person[] = Array.from({ length: 60 }, (_, i) => {
  const name = `${["Ada", "Ben", "Chen", "Dina", "Emil", "Fay", "Goran"][i % 7]} ${["Archer", "Bell", "Cole", "Dorn", "Eide"][i % 5]}`;
  return {
    id: String(i + 1),
    name,
    email: `${name.toLowerCase().replace(" ", ".")}${i + 1}@example.com`,
    role: ["Admin", "Editor", "Viewer"][i % 3],
    status: ["Active", "Pending", "Inactive"][(i * 2) % 3],
    country: COUNTRIES[(i * 7) % 40].name,
    orders: (i * 37) % 90,
  };
});
const tones: Record<string, BadgeVariant> = { Active: "success", Pending: "info", Inactive: "warning" };
const names = (list: string[]) => list.map((n) => ({ value: n, label: n }));

const col = createColumnHelper<Person>();
const columns = [
  col.accessor("name", {
    header: "Name",
    enableSorting: true,
    cell: ({ row: { original: p } }) => (
      <>
        <span className="block font-medium">{p.name}</span>
        <span className="block text-body-2 text-muted">{p.email}</span>
      </>
    ),
  }),
  col.accessor("role", { header: "Role", enableSorting: true }),
  col.accessor("status", { header: "Status", cell: (c) => <Badge variant={tones[c.getValue()]}>{c.getValue()}</Badge> }),
  col.accessor("country", { header: "Country", enableSorting: true }),
  col.accessor("orders", { header: "Orders", enableSorting: true, meta: { align: "right", descFirst: true, className: "tabular-nums" } }),
  col.display({
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    meta: { pin: "right" },
    cell: ({ row: { original: p } }) => (
      <span className="inline-flex gap-1">
        <IconButton label={`View ${p.name}`} icon={Eye} />
        <DropdownMenu label={`More actions for ${p.name}`} items={[{ label: "Edit", icon: Edit2, onSelect: () => {} }]} danger={[{ label: "Delete", icon: Trash, onSelect: () => {} }]} />
      </span>
    ),
  }),
];

const sections = [{ value: "all", label: "All" }, { value: "office", label: "Office supplies" }, { value: "print", label: "Print materials" }, { value: "gear", label: "Gear" }, { value: "events", label: "Events" }];
const views = [{ value: "orders", label: "Orders" }, { value: "revenue", label: "Revenue" }, { value: "visits", label: "Visits" }, { value: "returns", label: "Returns" }];

export function DataDemo() {
  const [section, setSection] = useState("all");
  const [view, setView] = useState("orders");
  return (
    <>
      <Demo id="DataTable">
        {/* TanStack Table reads the clock in development, which Next refuses in a page it prerenders. */}
        <Suspense>
          <PeopleTable />
          <DataTable columns={columns} data={undefined} loading empty="" caption="Loading" onSelectedChange={() => {}} />
          <DataTable columns={columns} data={[]} empty="No items found." caption="Empty" />
          <DataTable columns={columns} data={undefined} error="Check your connection, then try again." onRetry={() => {}} empty="" caption="Failed" />
        </Suspense>
      </Demo>
      <Demo id="Tabs">
        <Tabs label="Store categories" value={section} onChange={setSection} tabs={sections}>
          What is in {sections.find((s) => s.value === section)?.label.toLowerCase()}
        </Tabs>
        <div className="max-w-65">
          <LinkTabs label="Parts of this page" value="#Tabs" tabs={["DataTable", "TextField", "Combobox", "Tabs", "TabPill"].map((n) => ({ href: `#${n}`, label: n }))} />
        </div>
      </Demo>
      <Demo id="TabPill">
        <TabPill label="Figures" value={view} onChange={setView} tabs={views}>
          {views.find((v) => v.value === view)?.label} this month
        </TabPill>
        <div className="max-w-65">
          <TabPill label="Figures, narrow" value={view} onChange={setView} tabs={views}>
            The same tabs in a narrow place
          </TabPill>
        </div>
      </Demo>
      <Demo id="Progress">
        <div className="flex max-w-120 flex-col gap-6">
          <Progress label="Uploading photos.zip" value={64} />
          <Progress label="Setup" value={60} text="3 of 5 steps" />
          <Progress label="Storage" value={21} text="2.1 of 10 GB" small />
          <Progress label="Uploading report.pdf" value={38} error="The file is larger than 20 MB. Choose a smaller one." />
          <Progress label="Preparing your export" value={null} />
        </div>
      </Demo>
      <Demo id="Accordion">
        <div className="grid items-start gap-6 md:grid-cols-2">
          <Accordion
            open={["invite"]}
            items={[
              { id: "invite", title: "Who can invite members?", children: "Owners can. Everyone else can ask an owner to send the invitation." },
              { id: "plan", title: "Can I change my plan later?", children: "Yes, at any time. The new price starts with the next bill." },
              { id: "reports", title: "Where are old reports?", children: "Open Reports, then choose Archived." },
            ]}
          />
          <Accordion
            multiple
            open={["details", "team"]}
            items={[
              { id: "details", title: "Company details", end: <Badge variant="success">Done</Badge>, children: "Name, address and time zone are filled in." },
              { id: "team", title: "Invite your team", end: <Badge variant="info">2 left</Badge>, children: "Two invitations have not been accepted yet." },
              { id: "billing", title: "Billing", end: <Badge variant="outline">Owners only</Badge>, disabled: true, children: null },
            ]}
          />
        </div>
      </Demo>
      <Demo id="ScrollArea">
        <div className="grid gap-4 md:grid-cols-3">
          <ScrollArea label="People" className="h-45 rounded-lg border border-divider"><PeopleList /></ScrollArea>
          <ScrollArea label="People, accent, large bar" accent size="lg" className="h-45 rounded-lg border border-divider"><PeopleList /></ScrollArea>
          <ScrollArea label="People, with shadows, small bar" shadows size="sm" className="h-45 rounded-lg border border-divider"><PeopleList /></ScrollArea>
        </div>
        <ScrollArea label="People, side by side" className="rounded-lg border border-divider">
          <div className="flex w-max gap-3 p-4 pb-6">
            {people.slice(0, 14).map((p) => <span key={p.id} className="w-35 rounded-xl border border-divider p-4">{p.name}</span>)}
          </div>
        </ScrollArea>
      </Demo>
      <Demo id="ColorScale">
        <ColorScale />
      </Demo>
    </>
  );
}

function PeopleList() {
  return (
    <ul className="px-4 py-2">
      {people.slice(0, 12).map((p) => <li key={p.id} className="border-b border-divider py-2 last:border-b-0">{p.name}</li>)}
    </ul>
  );
}

/** A list with everything on it. In the app the server searches, sorts and pages, and the state is in the address. */
function PeopleTable() {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [country, setCountry] = useState("");
  const [sort, setSort] = useState("name");
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(25);
  const [selected, setSelected] = useState(["1", "36"]);

  const key = sort.replace("-", "") as keyof Person;
  const found = people
    .filter((p) => (!status || p.status === status) && (!country || p.country === country) && `${p.name} ${p.email}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (sort.startsWith("-") ? -1 : 1) * String(a[key]).localeCompare(String(b[key]), "en", { numeric: true }));
  const first = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };
  const clear = () => {
    setQ("");
    setStatus("");
    setCountry("");
    setPage(1);
  };
  return (
    <div className="flex flex-col gap-3">
      <TableToolbar
        search={<SearchInput value={q} onChange={first(setQ)} label="Search people" placeholder="Search name or email" />}
        onClear={status || country ? clear : undefined}
        end={<Button icon={Add}>Add member</Button>}
      >
        <FilterSelect id="d-status" label="Status" value={status} onChange={first(setStatus)} options={names(Object.keys(tones))} allLabel="All statuses" />
        <FilterSelect id="d-in" label="Country" value={country} onChange={first(setCountry)} options={names(COUNTRIES.slice(0, 40).map((c) => c.name))} allLabel="All countries" />
      </TableToolbar>
      <DataTable
        columns={columns}
        data={found.slice((page - 1) * perPage, page * perPage)}
        sort={sort}
        onSort={first(setSort)}
        empty={<>No people match. <Button variant="bare" className={tableAction} onClick={clear}>Clear filters</Button></>}
        getRowId={(p) => p.id}
        minWidth={860}
        caption="People"
        selected={selected}
        onSelectedChange={setSelected}
        rowName={(p) => p.name}
        bulkActions={<Button variant="tertiary" size="sm" icon={ArchiveBox} onClick={() => setSelected([])}>Archive</Button>}
      />
      <Pagination page={page} perPage={perPage} total={found.length} onPage={setPage} onPerPage={first(setPerPage)} />
    </div>
  );
}
