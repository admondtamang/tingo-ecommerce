"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, ExternalLink, KeyRound, Search, Users } from "lucide-react";
import { adminApi, errorMessage } from "@/lib/api";
import type { AdminUserDetail, AdminUserKind, AdminUserList, AdminUserRow } from "@/lib/types";
import { TextField, apiFailure, type FieldErrors } from "../form";
import { Notice, cls } from "../ui";
import { AdminHeader, useOnUnauthorized } from "./admin-shell";

const kinds: { value: AdminUserKind | ""; label: string }[] = [
  { value: "", label: "Everyone" },
  { value: "admin", label: "Admins" },
  { value: "customer", label: "Customers" },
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

/** Super admins: every account, with the organizations and vendors it works in. */
export function UsersView() {
  const onUnauthorized = useOnUnauthorized();
  const [kind, setKind] = useState<AdminUserKind | "">("");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminUserList | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let alive = true;
    adminApi.platform
      .users({ q: q || undefined, kind: kind || undefined, page })
      .then((d) => {
        if (!alive) return;
        setData(d);
        setFailure(null);
      })
      .catch((err) => alive && !onUnauthorized(err) && setFailure(errorMessage(err)));
    return () => {
      alive = false;
    };
  }, [q, kind, page, onUnauthorized]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.per_page)) : 1;
  return (
    <>
      <AdminHeader title="Members" />
      <div className="p-4 md:p-8 flex flex-col gap-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
            {kinds.map((k) => (
              <button
                key={k.value}
                type="button"
                aria-pressed={kind === k.value}
                onClick={() => {
                  setKind(k.value);
                  setPage(1);
                }}
                className={`h-9 px-4 rounded-full border font-body text-label-lg font-semibold ${
                  kind === k.value ? "border-primary text-primary bg-primary/10" : "border-outline-variant text-on-surface hover:bg-surface-container-low"
                }`}
              >
                {k.label}
              </button>
            ))}
          </div>
          <label className="relative lg:w-72">
            <span className="sr-only">Search members</span>
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-on-surface-variant" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or email…"
              className="w-full h-10 rounded-lg border border-outline-variant bg-surface-container-lowest pl-9 pr-3 font-body text-body-md focus:outline-none focus:border-primary"
            />
          </label>
        </div>

        {failure && <Notice>{failure}</Notice>}
        {data === null && !failure && <div className="h-40 rounded-xl bg-surface-container animate-pulse" />}
        {data && (
          <>
            {/* Phones: one card per account. */}
            <ul className="md:hidden flex flex-col gap-3">
              {data.users.length === 0 && (
                <li className="rounded-xl border border-outline-variant bg-surface-container-lowest px-4 py-8 text-center font-body text-on-surface-variant">
                  No members{q && ` matching “${q}”`}.
                </li>
              )}
              {data.users.map((u) => (
                <li key={u.id}>
                  <Link href={`/admin/platform/users/${u.id}`} className={`${cls.card} block p-4 font-body`}>
                    <span className="flex items-start justify-between gap-2">
                      <span className="min-w-0">
                        <span className="block font-semibold truncate">{u.name || u.email}</span>
                        <span className="block text-body-sm text-on-surface-variant truncate">{u.email}</span>
                      </span>
                      <UserBadges u={u} />
                    </span>
                    <span className="block mt-2 text-body-sm text-on-surface-variant">
                      {u.org_names || (u.is_super_admin ? "All organizations" : "Customer")}
                    </span>
                    {u.vendor_names && <span className="block text-body-sm">{u.vendor_names}</span>}
                  </Link>
                </li>
              ))}
            </ul>

            <div className={`${cls.card} hidden md:block overflow-x-auto`}>
              <table className="w-full min-w-[820px] font-body text-body-md">
                <thead className="bg-surface-container-low text-label-md text-on-surface-variant">
                  <tr>
                    <th className="px-6 py-3 font-semibold text-left">Member</th>
                    <th className="px-4 py-3 font-semibold text-left">Organizations</th>
                    <th className="px-4 py-3 font-semibold text-left">Vendors</th>
                    <th className="px-4 py-3 font-semibold text-left">Joined</th>
                    <th className="px-6 py-3">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.users.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-6 py-10 text-center text-on-surface-variant">
                        No members{q && ` matching “${q}”`}.
                      </td>
                    </tr>
                  )}
                  {data.users.map((u) => (
                    <tr key={u.id} className="border-t border-outline-variant align-top">
                      <td className="px-6 py-3">
                        <Link href={`/admin/platform/users/${u.id}`} className="font-semibold hover:text-primary hover:underline">
                          {u.name || u.email}
                        </Link>
                        <span className="block text-body-sm text-on-surface-variant">{u.email}</span>
                        <span className="mt-1 flex">
                          <UserBadges u={u} />
                        </span>
                      </td>
                      <td className="px-4 py-3 text-body-sm">
                        {u.org_names || <span className="text-on-surface-variant">{u.is_super_admin ? "All (super admin)" : "Customer"}</span>}
                      </td>
                      <td className="px-4 py-3 text-body-sm">{u.vendor_names || <span className="text-on-surface-variant">—</span>}</td>
                      <td className="px-4 py-3 text-body-sm whitespace-nowrap tabular-nums">{dateFmt.format(new Date(u.created_at))}</td>
                      <td className="px-6 py-3 text-right">
                        <Link href={`/admin/platform/users/${u.id}`} className={cls.btnSecondary}>
                          View
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {pages > 1 && (
              <nav className="flex items-center justify-between font-body text-body-sm" aria-label="Pages">
                <span className="text-on-surface-variant">
                  {data.total} members · page {page} of {pages}
                </span>
                <span className="flex gap-2">
                  <button type="button" className={cls.btnSecondary} disabled={page <= 1} onClick={() => setPage(page - 1)}>
                    <ChevronLeft className="size-4" aria-hidden="true" />
                    Previous
                  </button>
                  <button type="button" className={cls.btnSecondary} disabled={page >= pages} onClick={() => setPage(page + 1)}>
                    Next
                    <ChevronRight className="size-4" aria-hidden="true" />
                  </button>
                </span>
              </nav>
            )}
          </>
        )}
      </div>
    </>
  );
}

/** One account: edit name and email, send a password reset link, see its organizations and vendors. */
export function UserDetailView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const onUnauthorized = useOnUnauthorized();
  const [user, setUser] = useState<AdminUserDetail | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "reset" | null>(null);

  useEffect(() => {
    let alive = true;
    adminApi.platform
      .user(id)
      .then((u) => {
        if (!alive) return;
        setUser(u);
        setName(u.name);
        setEmail(u.email);
      })
      .catch((err) => alive && !onUnauthorized(err) && setFailure(errorMessage(err)));
    return () => {
      alive = false;
    };
  }, [id, onUnauthorized]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy("save");
    setErrors({});
    setFailure(null);
    setMessage(null);
    try {
      const u = await adminApi.platform.updateUser(id, { name: name.trim(), email: email.trim() });
      setUser(u);
      setName(u.name);
      setEmail(u.email);
      setMessage("Saved.");
    } catch (err) {
      if (onUnauthorized(err)) return;
      const f = apiFailure(err);
      setErrors(f.fields);
      setFailure(f.message);
    } finally {
      setBusy(null);
    }
  }

  async function sendReset() {
    if (!user || !window.confirm(`Email ${user.email} a link to set a new password? Their current password keeps working until they use it.`)) return;
    setBusy("reset");
    setFailure(null);
    setMessage(null);
    try {
      await adminApi.platform.sendPasswordReset(id);
      setMessage(`Password reset link sent to ${user.email}. It works for one hour.`);
    } catch (err) {
      if (!onUnauthorized(err)) setFailure(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  const dirty = user !== null && (name.trim() !== user.name || email.trim() !== user.email);
  return (
    <>
      <AdminHeader title={user ? user.name || user.email : "Member"}>
        <Link href="/admin/platform/users" className={cls.btnSecondary}>
          <ArrowLeft className="size-[18px]" aria-hidden="true" />
          <span className="hidden sm:inline">Members</span>
        </Link>
      </AdminHeader>
      <div className="p-4 md:p-8 flex flex-col gap-5 max-w-[1100px]">
        {failure && <Notice>{failure}</Notice>}
        {message && <Notice tone="info">{message}</Notice>}
        {!user && !failure && <div className="h-80 rounded-xl bg-surface-container animate-pulse" />}
        {user && (
          <div className="grid gap-5 lg:grid-cols-[1fr_340px] items-start">
            <div className="flex flex-col gap-5 min-w-0">
              <form onSubmit={save} noValidate className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`}>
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
        )}
      </div>
    </>
  );
}
