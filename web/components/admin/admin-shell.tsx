"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Building2, ExternalLink, LogOut, Package, ReceiptText, Store, Tags, TicketPercent, Users } from "lucide-react";
import { ApiRequestError, adminApi, errorMessage } from "@/lib/api";
import type { AdminMe, AdminOrgRef } from "@/lib/types";
import { Notice } from "../ui";

const ORG_KEY = "tingo.adminOrg";

interface AdminContextValue {
  me: AdminMe;
  /** null only for a super admin when no organization exists yet. */
  org: AdminOrgRef | null;
  /** Switch the selected organization (super admins: any). */
  selectOrg: (id: string) => void;
}

const AdminContext = createContext<AdminContextValue | null>(null);

export function useAdmin() {
  const ctx = useContext(AdminContext);
  if (!ctx) throw new Error("useAdmin must be used inside <AdminShell>");
  return ctx;
}

/** The selected organization. Org pages only render when there is one. */
export function useOrg(): AdminOrgRef {
  const { org } = useAdmin();
  if (!org) throw new Error("useOrg needs a selected organization");
  return org;
}

/** Owners and super admins manage members; staff can only see them. */
export function useCanManageMembers() {
  const { org } = useAdmin();
  return org?.role === "owner" || org?.role === "super_admin";
}

/** Call from admin data loaders: sends the user to sign in when the session has ended. */
export function useOnUnauthorized() {
  const router = useRouter();
  return useCallback(
    (err: unknown) => {
      if (err instanceof ApiRequestError && err.status === 401) {
        router.replace("/admin/login");
        return true;
      }
      return false;
    },
    [router],
  );
}

const orgNav = [
  { href: "/admin/orders", label: "Orders", icon: ReceiptText },
  { href: "/admin/products", label: "Products", icon: Package },
  { href: "/admin/members", label: "Members", icon: Users },
];

const platformNav = [
  { href: "/admin/platform/orgs", label: "Organizations", icon: Building2 },
  { href: "/admin/platform/vendors", label: "Vendors", icon: Store },
  { href: "/admin/platform/coupons", label: "Coupons", icon: TicketPercent },
  { href: "/admin/platform/categories", label: "Categories", icon: Tags },
];

function AdminLogo() {
  return (
    <span className="inline-flex items-center gap-2 text-on-surface">
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="4" fill="#0037B0" />
        <circle cx="12" cy="12" r="4.5" fill="#FFFFFF" />
      </svg>
      <span className="font-headline text-title-lg font-semibold tracking-tight">TINGO Admin</span>
    </span>
  );
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const onUnauthorized = useOnUnauthorized();
  const [me, setMe] = useState<AdminMe | null>(null);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [noAccess, setNoAccess] = useState(false);

  useEffect(() => {
    let alive = true;
    adminApi
      .me()
      .then((m) => {
        if (!alive) return;
        const saved = localStorage.getItem(ORG_KEY);
        setMe(m);
        setOrgId(m.orgs.find((o) => o.id === saved)?.id ?? m.orgs[0]?.id ?? null);
      })
      .catch((err) => {
        if (!alive || onUnauthorized(err)) return;
        if (err instanceof ApiRequestError && err.status === 403) setNoAccess(true);
        else setFailure(errorMessage(err));
      });
    return () => {
      alive = false;
    };
  }, [onUnauthorized]);

  async function signOut() {
    await adminApi.signOut().catch(() => undefined);
    // Full load: drop every cached admin view of this session.
    window.location.assign(new URL("/admin/login", window.location.origin).href);
  }

  function chooseOrg(id: string) {
    localStorage.setItem(ORG_KEY, id);
    setOrgId(id);
    // A detail page belongs to the previous org: go back to its list.
    const list = orgNav.find((n) => pathname.startsWith(n.href + "/"));
    if (list) router.push(list.href);
  }

  if (noAccess) {
    return (
      <main className="flex-1 grid place-items-center p-8">
        <div className="flex flex-col items-center gap-4 text-center max-w-sm">
          <Notice tone="info">You&apos;re signed in with an account that has no admin access.</Notice>
          <div className="flex gap-2">
            <Link href="/" className="inline-flex items-center h-10 px-4 rounded-lg border border-outline-variant font-body text-label-lg font-semibold">
              Go to the store
            </Link>
            <button type="button" onClick={signOut} className="inline-flex items-center h-10 px-4 rounded-lg bg-primary text-on-primary font-body text-label-lg font-semibold">
              Sign in as someone else
            </button>
          </div>
        </div>
      </main>
    );
  }

  if (failure) {
    return (
      <main className="flex-1 grid place-items-center p-8">
        <Notice>{failure}</Notice>
      </main>
    );
  }
  const org = me?.orgs.find((o) => o.id === orgId);
  if (!me) {
    return <main className="flex-1 grid place-items-center p-8 text-on-surface-variant font-body">Loading…</main>;
  }
  if (!org && !me.is_super_admin) {
    return (
      <main className="flex-1 grid place-items-center p-8">
        <Notice tone="info">Your account is not part of any organization yet.</Notice>
      </main>
    );
  }
  const onPlatform = pathname.startsWith("/admin/platform");
  const navLink = ({ href, label, icon: Icon }: (typeof orgNav)[number]) => {
    const active = pathname.startsWith(href);
    return (
      <Link
        key={href}
        href={href}
        aria-current={active ? "page" : undefined}
        className={`flex items-center gap-3 rounded-lg px-3 h-10 font-body text-label-lg font-semibold whitespace-nowrap ${
          active ? "bg-primary/10 text-primary" : "text-on-surface-variant hover:bg-surface-container-low"
        }`}
      >
        <Icon className="size-[18px]" aria-hidden="true" />
        {label}
      </Link>
    );
  };

  return (
    <AdminContext.Provider value={{ me, org: org ?? null, selectOrg: chooseOrg }}>
      <div className="flex-1 flex flex-col md:flex-row min-h-screen">
        <aside className="md:w-60 md:shrink-0 md:h-screen md:sticky md:top-0 border-b md:border-b-0 md:border-r border-outline-variant bg-surface-container-lowest flex flex-col">
          <div className="px-6 py-5">
            <AdminLogo />
          </div>
          {org && me.orgs.length > 1 ? (
            <div className="px-4 pb-3">
              <label htmlFor="org" className="block mb-1 px-2 font-body text-label-sm text-on-surface-variant">
                Organization
              </label>
              <select
                id="org"
                value={org.id}
                onChange={(e) => chooseOrg(e.target.value)}
                className="w-full h-10 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 font-body text-body-md"
              >
                {me.orgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            org && <p className="px-6 pb-3 font-body text-body-sm text-on-surface-variant">{org.name}</p>
          )}
          <nav className="px-4 flex md:flex-col gap-1 overflow-x-auto no-scrollbar" aria-label="Admin">
            {org && orgNav.map(navLink)}
            {me.is_super_admin && (
              <>
                <p className="hidden md:block px-3 pt-4 pb-1 font-body text-label-sm font-semibold uppercase tracking-wide text-on-surface-variant">
                  Platform
                </p>
                <span className="md:hidden w-px shrink-0 bg-outline-variant my-2" aria-hidden="true" />
                {platformNav.map(navLink)}
              </>
            )}
          </nav>
          <div className="hidden md:flex mt-auto mx-4 py-4 border-t border-outline-variant flex-col gap-1">
            <p className="px-3 pb-2 font-body text-body-sm text-on-surface-variant truncate" title={me.email}>
              {me.email}
              {me.is_super_admin && <span className="block text-label-sm text-primary">Super admin</span>}
            </p>
            <Link href="/" className="flex items-center gap-3 rounded-lg px-3 h-10 font-body text-label-lg text-on-surface-variant hover:bg-surface-container-low">
              <ExternalLink className="size-[18px]" aria-hidden="true" />
              View store
            </Link>
            <button
              type="button"
              onClick={signOut}
              className="flex items-center gap-3 rounded-lg px-3 h-10 font-body text-label-lg text-on-surface-variant hover:bg-surface-container-low"
            >
              <LogOut className="size-[18px]" aria-hidden="true" />
              Sign out
            </button>
          </div>
        </aside>
        <main className="flex-1 min-w-0 bg-surface">
          {org || onPlatform ? (
            children
          ) : (
            <div className="p-8">
              <Notice tone="info">
                No organization exists yet.{" "}
                <Link href="/admin/platform/orgs" className="underline font-semibold">
                  Create one
                </Link>
                .
              </Notice>
            </div>
          )}
        </main>
      </div>
    </AdminContext.Provider>
  );
}

export function AdminHeader({ title, children }: { title: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="flex items-center justify-between gap-4 px-4 md:px-8 h-16 border-b border-outline-variant">
      <h1 className="text-headline-md font-semibold truncate">{title}</h1>
      {children}
    </header>
  );
}

const statusStyle = {
  pending: "bg-surface-container-high text-on-surface",
  out_for_delivery: "bg-primary/10 text-primary",
  collected: "bg-success-container text-on-success-container",
  cancelled: "bg-error-container text-on-error-container",
} as const;

export const statusLabel = {
  pending: "Pending",
  out_for_delivery: "Out for delivery",
  collected: "Collected",
  cancelled: "Cancelled",
} as const;

export function StatusBadge({ status }: { status: keyof typeof statusStyle }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-body text-label-sm font-semibold whitespace-nowrap ${statusStyle[status]}`}>
      {statusLabel[status]}
    </span>
  );
}
