"use client";

import Link from "next/link";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createColumnHelper } from "@tanstack/react-table";
import { use, useMemo, useState } from "react";
import { ArrowLeft, ExternalLink, KeyRound, Users } from "lucide-react";
import { adminApi, errorMessage } from "@/lib/api";
import type { AdminUserDetail, AdminUserKind, AdminUserRow } from "@/lib/types";
import { TextField, apiFailure, type FieldErrors } from "../form";
import { Notice, cls } from "../ui";
import { AdminHeader } from "./admin-shell";
import { DataTable, Pagination } from "./list/data-table";
import { FilterSelect, SearchInput } from "./list/search-input";
import { useListParams } from "./list/use-list-params";
import { adminKeys } from "./query-keys";

const kinds: { value: AdminUserKind | ""; label: string }[] = [
  { value: "", label: "Everyone" },
  { value: "admin", label: "Admins" },
  { value: "customer", label: "Customers" },
  { value: "super_admin", label: "Super admins" },
];

const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

function UserBadges({ u }: { u: Pick<AdminUserRow, "is_super_admin" | "has_password" | "locked"> }) {
  const badge = (text: string, tone: string) => (
    <span key={text} className={`rounded-full px-2 py-0.5 text-label-sm font-semibold whitespace-nowrap ${tone}`}>
      {text}
    </span>
  );
  return (
    <span className="inline-flex flex-wrap gap-1">
      {u.is_super_admin && badge("Super admin", "bg-primary/10 text-primary")}
      {!u.has_password && badge("Invited", "bg-surface-container-high text-on-surface")}
      {u.locked && badge("Locked", "bg-error-container text-on-error-container")}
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
const col = createColumnHelper<AdminUserRow>();
const userHref = (u: { id: string }) => `/admin/platform/users/${u.id}`;

/** Super admins: every account, with the organizations and vendors it works in. */
export function UsersView() {
  const lp = useListParams({ defaultSort: "email", filters });
  const kind = (lp.filters.kind ?? "") as AdminUserKind | "";
  const params = lp.params as typeof lp.params & { kind?: AdminUserKind };
  const query = useQuery({
    queryKey: adminKeys.platform("users", params),
    queryFn: () => adminApi.platform.users(params),
    placeholderData: keepPreviousData,
  });
  const data = query.data;

  const columns = useMemo(
    () => [
      col.accessor("email", {
        id: "email",
        header: "Member",
        enableSorting: true,
        cell: (c) => {
          const u = c.row.original;
          return (
            <>
              <Link href={userHref(u)} className="font-semibold hover:text-primary hover:underline">
                {u.name || u.email}
              </Link>
              <span className="block text-body-sm text-on-surface-variant">{u.email}</span>
              <span className="mt-1 flex">
                <UserBadges u={u} />
              </span>
            </>
          );
        },
      }),
      col.accessor("org_names", {
        header: "Organizations",
        cell: (c) => c.getValue() || <span className="text-on-surface-variant">{c.row.original.is_super_admin ? "All (super admin)" : "Customer"}</span>,
        meta: { className: "text-body-sm" },
      }),
      col.accessor("vendor_names", {
        header: "Vendors",
        cell: (c) => c.getValue() || <span className="text-on-surface-variant">—</span>,
        meta: { className: "text-body-sm" },
      }),
      col.accessor("created_at", {
        id: "created_at",
        header: "Joined",
        enableSorting: true,
        cell: (c) => dateFmt.format(new Date(c.getValue())),
        meta: { descFirst: true, className: "text-body-sm whitespace-nowrap tabular-nums" },
      }),
      col.display({
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: (c) => (
          <Link href={userHref(c.row.original)} className={cls.btnSecondary}>
            View
          </Link>
        ),
        meta: { align: "right" },
      }),
    ],
    [],
  );

  return (
    <>
      <AdminHeader title="Members" />
      <div className="p-4 md:p-8 flex flex-col gap-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
            {kinds.map((k) => (
              <button
                key={k.value}
                type="button"
                aria-pressed={kind === k.value}
                onClick={() => lp.set({ kind: k.value })}
                className={`h-9 px-4 rounded-full border font-body text-label-lg font-semibold ${
                  kind === k.value ? "border-primary text-primary bg-primary/10" : "border-outline-variant text-on-surface hover:bg-surface-container-low"
                }`}
              >
                {k.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <SearchInput value={lp.q} onChange={(q) => lp.set({ q })} label="Search members" placeholder="Search name or email…" className="w-full sm:w-72" />
            <FilterSelect id="user-sort" label="Sort" value={lp.sort} onChange={(v) => lp.set({ sort: v })} className="md:hidden">
              {sorts.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </FilterSelect>
          </div>
        </div>

        {query.isError && <Notice>{errorMessage(query.error)}</Notice>}

        <DataTable
          columns={columns}
          data={data?.items}
          sort={lp.sort}
          onSort={(sort) => lp.set({ sort })}
          loading={query.isFetching}
          empty={`No members${lp.q ? ` matching “${lp.q}”` : ""}.`}
          getRowId={(u) => u.id}
          minWidth={820}
          caption="Members"
          card={(u) => (
            <Link href={userHref(u)} className={`${cls.card} block p-4 font-body hover:border-primary`}>
              <span className="flex items-start justify-between gap-2">
                <span className="min-w-0">
                  <span className="block font-semibold truncate">{u.name || u.email}</span>
                  <span className="block text-body-sm text-on-surface-variant truncate">{u.email}</span>
                </span>
                <UserBadges u={u} />
              </span>
              <span className="block mt-2 text-body-sm text-on-surface-variant">{u.org_names || (u.is_super_admin ? "All organizations" : "Customer")}</span>
              {u.vendor_names && <span className="block text-body-sm">{u.vendor_names}</span>}
            </Link>
          )}
        />
        {data && <Pagination page={data.page} perPage={data.per_page} total={data.total} onPage={(page) => lp.set({ page })} onPerPage={(per_page) => lp.set({ per_page })} />}
      </div>
    </>
  );
}

/** One account: edit name and email, send a password reset link, see its organizations and vendors. */
export function UserDetailView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const query = useQuery({ queryKey: adminKeys.user(id), queryFn: () => adminApi.platform.user(id) });
  const user = query.data;
  return (
    <>
      <AdminHeader title={user ? user.name || user.email : "Member"}>
        <Link href="/admin/platform/users" className={cls.btnSecondary}>
          <ArrowLeft className="size-[18px]" aria-hidden="true" />
          <span className="hidden sm:inline">Members</span>
        </Link>
      </AdminHeader>
      <div className="p-4 md:p-8 flex flex-col gap-5 max-w-[1100px]">
        {query.isError && <Notice>{errorMessage(query.error)}</Notice>}
        {query.isPending && <div className="h-80 rounded-xl bg-surface-container animate-pulse" />}
        {user && <UserDetail key={user.id} user={user} />}
      </div>
    </>
  );
}

function UserDetail({ user }: { user: AdminUserDetail }) {
  const qc = useQueryClient();
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () => adminApi.platform.updateUser(user.id, { name: name.trim(), email: email.trim() }),
    onMutate: () => {
      setErrors({});
      setFailure(null);
      setMessage(null);
    },
    onSuccess: (u) => {
      qc.setQueryData(adminKeys.user(user.id), u);
      setName(u.name);
      setEmail(u.email);
      setMessage("Saved.");
      void qc.invalidateQueries({ queryKey: adminKeys.platform("users") });
    },
    onError: (err) => {
      const f = apiFailure(err);
      setErrors(f.fields);
      setFailure(f.message);
    },
  });
  const reset = useMutation({
    mutationFn: () => adminApi.platform.sendPasswordReset(user.id),
    onMutate: () => {
      setFailure(null);
      setMessage(null);
    },
    onSuccess: () => setMessage(`Password reset link sent to ${user.email}. It works for one hour.`),
    onError: (err) => setFailure(errorMessage(err)),
  });
  const busy = save.isPending ? "save" : reset.isPending ? "reset" : null;

  function onSave(e: React.FormEvent) {
    e.preventDefault();
    save.mutate();
  }
  function sendReset() {
    if (window.confirm(`Email ${user.email} a link to set a new password? Their current password keeps working until they use it.`)) reset.mutate();
  }

  const dirty = name.trim() !== user.name || email.trim() !== user.email;
  return (
    <>
      {failure && <Notice>{failure}</Notice>}
      {message && <Notice tone="info">{message}</Notice>}
          <div className="grid gap-5 lg:grid-cols-[1fr_340px] items-start">
            <div className="flex flex-col gap-5 min-w-0">
              <form onSubmit={onSave} noValidate className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-title-lg font-semibold">Profile</h2>
                  <UserBadges u={{ is_super_admin: user.is_super_admin, has_password: user.has_password, locked: user.locked_until !== null }} />
                </div>
                <TextField id="user-name" label="Name" value={name} onChange={setName} error={errors.name} maxLength={100} />
                <TextField id="user-email" label="Email" type="email" value={email} onChange={setEmail} error={errors.email} hint="They sign in with this address." />
                <button type="submit" className={`${cls.btnPrimary.replace("h-12", "h-10")} self-start`} disabled={!dirty || busy !== null}>
                  {busy === "save" ? "Saving…" : "Save changes"}
                </button>
              </form>

              <section className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`}>
                <h2 className="text-title-lg font-semibold">Organizations and vendors</h2>
                {user.is_super_admin && (
                  <p className="font-body text-body-md text-on-surface-variant">Super admin: can open every organization and vendor.</p>
                )}
                {user.orgs.length === 0 && !user.is_super_admin && (
                  <p className="font-body text-body-md text-on-surface-variant">Customer: not a member of any organization.</p>
                )}
                {user.orgs.map((o) => (
                  <div key={o.id} className="rounded-lg border border-outline-variant">
                    <p className="flex items-center justify-between gap-2 px-4 py-3 border-b border-outline-variant bg-surface-container-low font-body">
                      <span className="font-semibold">{o.name}</span>
                      <span className="text-label-sm font-semibold uppercase tracking-wide text-on-surface-variant">{o.role}</span>
                    </p>
                    {o.vendors.length === 0 ? (
                      <p className="px-4 py-3 font-body text-body-sm text-on-surface-variant">No vendors yet.</p>
                    ) : (
                      <ul>
                        {o.vendors.map((v) => (
                          <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-t first:border-t-0 border-outline-variant font-body text-body-md">
                            <span>
                              {v.name}
                              {!v.active && <span className="text-on-surface-variant"> (inactive)</span>}
                            </span>
                            <span className="flex gap-1">
                              <Link
                                href={`/admin/platform/v/${v.id}/members`}
                                className="inline-flex items-center gap-1 h-8 px-3 rounded-lg text-label-md font-semibold text-primary hover:bg-primary/10"
                              >
                                <Users className="size-4" aria-hidden="true" />
                                Members
                              </Link>
                              <Link
                                href={`/vendors/${v.slug}`}
                                target="_blank"
                                className="inline-flex items-center gap-1 h-8 px-3 rounded-lg text-label-md font-semibold text-primary hover:bg-primary/10"
                              >
                                <ExternalLink className="size-4" aria-hidden="true" />
                                Store
                              </Link>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </section>
            </div>

            <aside className={`${cls.card} p-5 md:p-6 flex flex-col gap-4 font-body`}>
              <h2 className="text-title-lg font-semibold">Password</h2>
              <p className="text-body-md text-on-surface-variant">
                {user.has_password
                  ? "Send a one-time link (valid for one hour) so they can choose a new password. You never see their password."
                  : "They haven't set a password yet. Send a link so they can choose one."}
              </p>
              {user.locked_until && (
                <p className="text-body-sm text-error">
                  Locked after too many wrong passwords until {new Date(user.locked_until).toLocaleTimeString()}. Setting a new password unlocks it.
                </p>
              )}
              <button type="button" onClick={sendReset} disabled={busy !== null} className={`${cls.btnSecondary} self-start`}>
                <KeyRound className="size-[18px]" aria-hidden="true" />
                {busy === "reset" ? "Sending…" : "Send password reset link"}
              </button>
              <dl className="pt-4 border-t border-outline-variant grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-body-sm">
                <dt className="text-on-surface-variant">Joined</dt>
                <dd>{dateFmt.format(new Date(user.created_at))}</dd>
              </dl>
            </aside>
      </div>
    </>
  );
}
