"use client";

import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { use, useState } from "react";
import { Badge } from "@/components/ds/badge";
import { Button, ButtonLink } from "@/components/ds/button";
import { DataTable, Pagination } from "@/components/ds/data-table";
import { useConfirm } from "@/components/ds/dialog";
import { TextField } from "@/components/ds/field";
import { FormSection, FormSections } from "@/components/ds/form-section";
import { ExportSquare, Key, People } from "@/components/ds/icons";
import { InlineAlert } from "@/components/ds/inline-alert";
import { Skeleton } from "@/components/ds/spinner";
import { FilterSelect, SearchInput, TableToolbar } from "@/components/ds/table-toolbar";
import { adminApi, errorMessage } from "@/lib/api";
import { focusInvalid } from "@/lib/form";
import type { AdminUserDetail, AdminUserKind, AdminUserRow } from "@/lib/types";
import { AdminHeader } from "./admin-shell";
import { AdminPage, ListBox, SortSelect, shortDate, usePlatformList, useSave } from "./common";
import { useListParams } from "./list/use-list-params";
import { adminKeys } from "./query-keys";

const kinds: { value: AdminUserKind; label: string }[] = [
  { value: "admin", label: "Admins" },
  { value: "customer", label: "Customers" },
  { value: "super_admin", label: "Super admins" },
];

function UserBadges({ u }: { u: Pick<AdminUserRow, "is_super_admin" | "has_password" | "locked"> }) {
  return (
    <span className="inline-flex flex-wrap gap-1 empty:hidden">
      {u.is_super_admin && <Badge variant="deep">Super admin</Badge>}
      {!u.has_password && <Badge>Invited</Badge>}
      {u.locked && <Badge variant="destructive">Locked</Badge>}
    </span>
  );
}

const filters = ["kind"] as const;
const sorts = [
  { value: "email", label: "Email A–Z" },
  { value: "name", label: "Name A–Z" },
  { value: "-created_at", label: "Newest first" },
  { value: "created_at", label: "Oldest first" },
];
const userHref = (u: { id: string }) => `/admin/platform/users/${u.id}`;

const col = createColumnHelper<AdminUserRow>();
const columns = [
  col.accessor("email", {
    id: "email",
    header: "Member",
    enableSorting: true,
    cell: ({ row: { original: u } }) => (
      <>
        <span className="flex items-center gap-2">
          <Link href={userHref(u)} className="rounded-xs font-semibold text-link underline-offset-5 hover:underline focus-ring">
            {u.name || u.email}
          </Link>
          <UserBadges u={u} />
        </span>
        <span className="block text-muted">{u.email}</span>
      </>
    ),
  }),
  col.accessor("org_names", {
    header: "Organizations",
    cell: (c) => c.getValue() || <span className="text-muted">{c.row.original.is_super_admin ? "All (super admin)" : "Customer"}</span>,
    meta: { className: "max-w-80 whitespace-normal" },
  }),
  col.accessor("vendor_names", {
    header: "Vendors",
    cell: (c) => c.getValue() || <span className="text-muted">—</span>,
    meta: { className: "max-w-80 whitespace-normal" },
  }),
  col.accessor("created_at", {
    id: "created_at",
    header: "Joined",
    enableSorting: true,
    cell: (c) => shortDate.format(new Date(c.getValue())),
    meta: { descFirst: true, className: "tabular-nums" },
  }),
  col.display({
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    cell: ({ row: { original: u } }) => (
      <ButtonLink variant="secondary" size="sm" href={userHref(u)} aria-label={`View ${u.name || u.email}`}>
        View
      </ButtonLink>
    ),
    meta: { pin: "right" },
  }),
];

/** Super admins: every account, with the organizations and vendors it works in. */
export function UsersView() {
  const lp = useListParams({ defaultSort: "email", filters });
  const kind = lp.filters.kind ?? "";
  const query = usePlatformList("users", lp.params as typeof lp.params & { kind?: AdminUserKind }, adminApi.platform.users);
  const data = query.data;

  return (
    <>
      <AdminHeader title="Members" />
      <AdminPage>
        <ListBox>
          <TableToolbar
            search={<SearchInput value={lp.q} onChange={(q) => lp.set({ q })} label="Search members" placeholder="Search name or email…" />}
            onClear={kind ? () => lp.set({ q: undefined, kind: undefined }) : undefined}
          >
            <FilterSelect id="user-kind" label="Account type" allLabel="Everyone" value={kind} onChange={(k) => lp.set({ kind: k })} options={kinds} />
            <SortSelect id="user-sort" lp={lp} options={sorts} />
          </TableToolbar>
          <DataTable
            columns={columns}
            data={data?.items}
            sort={lp.sort}
            onSort={(sort) => lp.set({ sort })}
            loading={query.isFetching}
            empty={`No members${lp.q ? ` matching “${lp.q}”` : ""}.`}
            error={query.isError ? errorMessage(query.error) : undefined}
            onRetry={() => query.refetch()}
            getRowId={(u) => u.id}
            minWidth={820}
            caption="Members"
            card={(u) => <UserCard user={u} />}
          />
          {data && <Pagination page={data.page} perPage={data.per_page} total={data.total} onPage={(page) => lp.set({ page })} onPerPage={(per_page) => lp.set({ per_page })} />}
        </ListBox>
      </AdminPage>
    </>
  );
}

/** One member of the list, on phones. */
function UserCard({ user: u }: { user: AdminUserRow }) {
  return (
    <Link href={userHref(u)} className="block rounded-xl border border-divider bg-surface-raised p-4 hover:border-control-hover focus-ring">
      <span className="flex items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="block truncate font-semibold text-link">{u.name || u.email}</span>
          <span className="block truncate text-muted">{u.email}</span>
        </span>
        <UserBadges u={u} />
      </span>
      <span className="mt-2 block text-muted">{u.org_names || (u.is_super_admin ? "All organizations" : "Customer")}</span>
      {u.vendor_names && <span className="block">{u.vendor_names}</span>}
    </Link>
  );
}

const crumbs = [{ href: "/admin/platform/users", label: "Members" }];

/** One account: edit name and email, send a password reset link, see its organizations and vendors. */
export function UserDetailView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const query = useQuery({ queryKey: adminKeys.user(id), queryFn: () => adminApi.platform.user(id) });
  const user = query.data;
  return (
    <>
      <AdminHeader title={user ? user.name || user.email : "Member"} crumbs={crumbs} />
      <AdminPage narrow>
        {query.isError && <InlineAlert tone="error" live title="Couldn't load this member">{errorMessage(query.error)}</InlineAlert>}
        {query.isPending && <Skeleton className="h-80" />}
        {user && <UserDetail key={user.id} user={user} />}
      </AdminPage>
    </>
  );
}

function UserDetail({ user }: { user: AdminUserDetail }) {
  const qc = useQueryClient();
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [saved, setSaved] = useState(false);
  const save = useSave();
  const reset = useMutation({ mutationFn: () => adminApi.platform.sendPasswordReset(user.id) });
  const [ask, question] = useConfirm();

  async function onSave(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setSaved(false);
    reset.reset(); // its message names the address, which may change now
    const ok = await save.run(async () => {
      const u = await adminApi.platform.updateUser(user.id, { name: name.trim(), email: email.trim() });
      qc.setQueryData(adminKeys.user(user.id), u);
      setName(u.name);
      setEmail(u.email);
    });
    if (!ok) return focusInvalid(form);
    setSaved(true);
    void qc.invalidateQueries({ queryKey: adminKeys.platform("users") });
  }

  async function sendReset() {
    const text = <span className="wrap-anywhere">{user.email} gets an email with a link to set a new password. Their current password keeps working until they use it.</span>;
    if (await ask({ title: "Send a password reset link?", text, action: "Send link", icon: Key })) reset.mutate();
  }

  const dirty = name.trim() !== user.name || email.trim() !== user.email;
  return (
    <FormSections>
      <form onSubmit={onSave} noValidate>
        <FormSection
          title="Profile"
          description={
            <>
              Joined {shortDate.format(new Date(user.created_at))}
              <span className="mt-2 block has-[>:empty]:hidden">
                <UserBadges u={{ is_super_admin: user.is_super_admin, has_password: user.has_password, locked: user.locked_until !== null }} />
              </span>
            </>
          }
        >
          {save.failure && <InlineAlert tone="error" live>{save.failure}</InlineAlert>}
          {saved && <InlineAlert tone="success" live>Saved.</InlineAlert>}
          <TextField id="user-name" label="Name" value={name} onChange={setName} error={save.errors.name} maxLength={100} />
          <TextField id="user-email" label="Email" type="email" value={email} onChange={setEmail} error={save.errors.email} hint="They sign in with this address." />
          <Button type="submit" className="self-end" pending={save.busy} disabled={!dirty || reset.isPending}>Save changes</Button>
        </FormSection>
      </form>

      <FormSection
        title="Password"
        description={
          user.has_password
            ? "Send a one-time link (valid for one hour) so they can choose a new password. You never see their password."
            : "They haven't set a password yet. Send a link so they can choose one."
        }
      >
        {user.locked_until && (
          <InlineAlert tone="warning">
            Locked after too many wrong passwords until {new Date(user.locked_until).toLocaleTimeString()}. Setting a new password unlocks it.
          </InlineAlert>
        )}
        {reset.isError && <InlineAlert tone="error" live>{errorMessage(reset.error)}</InlineAlert>}
        {reset.isSuccess && <InlineAlert tone="success" live>Password reset link sent to {user.email}. It works for one hour.</InlineAlert>}
        <Button variant="secondary" icon={Key} className="self-start" onClick={sendReset} pending={reset.isPending} disabled={save.busy}>Send password reset link</Button>
      </FormSection>

      <FormSection title="Organizations and vendors">
        {user.is_super_admin && <p>Super admin: can open every organization and vendor.</p>}
        {user.orgs.length === 0 && !user.is_super_admin && <p>Customer: not a member of any organization.</p>}
        {user.orgs.map((o) => (
          <div key={o.id}>
            <h3 className="flex items-center justify-between gap-2 border-b border-divider pb-2 font-sans text-body-1 font-semibold text-heading">
              {o.name}
              <Badge variant="outline">{o.role === "owner" ? "Owner" : "Staff"}</Badge>
            </h3>
            {o.vendors.length === 0 ? (
              <p className="py-3 text-muted">No vendors yet.</p>
            ) : (
              <ul className="divide-y divide-divider">
                {o.vendors.map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      {v.name}
                      {!v.active && <span className="text-muted"> (inactive)</span>}
                    </span>
                    <span className="-mr-3 ml-auto flex">
                      <ButtonLink variant="tertiary" size="sm" icon={People} href={`/admin/platform/v/${v.id}/members`} aria-label={`Members of ${v.name}`}>
                        Members
                      </ButtonLink>
                      <ButtonLink variant="tertiary" size="sm" icon={ExportSquare} href={`/vendors/${v.slug}`} target="_blank" aria-label={`Store page of ${v.name}`}>
                        Store
                      </ButtonLink>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </FormSection>
      {question}
    </FormSections>
  );
}
