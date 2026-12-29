"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Building2, CodeXml, ExternalLink, LogOut, Package, ReceiptText, ScrollText, ShieldCheck, Store, Tags, TicketPercent, Truck, UserCog, Users } from "lucide-react";
import { ApiRequestError, adminApi, errorMessage } from "@/lib/api";
import type { AdminCurrentVendor, AdminMe } from "@/lib/types";
import { Notice } from "../ui";

const VENDOR_KEY = "tingo.adminVendor";

interface AdminContextValue {
  me: AdminMe;
  /** The vendor the vendor screens work in; null when the user has none. */
  vendor: AdminCurrentVendor | null;
  /** Switch to another of the user's vendors. */
  selectVendor: (id: string) => void;
  /** Reads /admin/me again, e.g. after the vendor's currency changed. */
  refresh: () => Promise<void>;
}

/** Every vendor the user can open, flattened from their organizations. */
function vendorsOf(me: AdminMe): AdminCurrentVendor[] {
  return me.orgs.flatMap((o) => o.vendors.map((v) => ({ ...v, org_id: o.id, org_name: o.name, role: o.role })));
}

const AdminContext = createContext<AdminContextValue | null>(null);

export function useAdmin() {
  const ctx = useContext(AdminContext);
  if (!ctx) throw new Error("useAdmin must be used inside <AdminShell>");
  return ctx;
}

/**
 * A vendor opened from the platform screens: a super admin works on it as
 * themselves (no masquerade), and the API audits every change.
 */
const ScopeContext = createContext<AdminCurrentVendor | null>(null);

/** The vendor a vendor screen works in: the platform scope, else the selected one. */
export function useVendor(): AdminCurrentVendor {
  const scoped = useContext(ScopeContext);
  const { vendor } = useAdmin();
  const v = scoped ?? vendor;
  if (!v) throw new Error("useVendor needs a selected vendor");
  return v;
}

/** Where a vendor screen's links go: the vendor lists, or the platform ones in a scope. */
export function useVendorLinks() {
  const scoped = useContext(ScopeContext);
  if (scoped) {
    const base = `/admin/platform/v/${scoped.id}`;
    return {
      orders: "/admin/platform/orders",
      products: "/admin/platform/products",
      order: (id: string) => `${base}/orders/${id}`,
      product: (id: string) => `${base}/products/${id}`,
      /** Super admins only: the whole order, with the other vendors' packages. */
      primaryOrder: (number: string) => `/admin/platform/orders/${encodeURIComponent(number)}`,
      customerOrders: (contact: string) => `/admin/platform/orders?${new URLSearchParams({ q: contact, vendor_id: scoped.id })}`,
    };
  }
  return {
    orders: "/admin/orders",
    products: "/admin/products",
    order: (id: string) => `/admin/orders/${id}`,
    product: (id: string) => `/admin/products/${id}`,
    primaryOrder: undefined,
    customerOrders: (contact: string) => `/admin/orders?${new URLSearchParams({ q: contact })}`,
  };
}

/** Owners and super admins manage members; staff can only see them. */
export function useCanManageMembers() {
  return useVendor().role === "owner";
}

/** Platform pages for one vendor (/admin/platform/v/[vendor]/…): loads it and scopes the vendor screens to it. */
export function PlatformVendorScope({ vendorId, children }: { vendorId: string; children: React.ReactNode }) {
  const onUnauthorized = useOnUnauthorized();
  const [vendor, setVendor] = useState<AdminCurrentVendor | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    adminApi
      .vendor(vendorId)
      .then((v) => alive && setVendor({ id: v.id, name: v.name, slug: v.slug, active: v.active, currency: v.currency, org_id: v.org_id, org_name: v.org_name, role: v.role }))
      .catch((err) => alive && !onUnauthorized(err) && setFailure(errorMessage(err)));
    return () => {
      alive = false;
    };
  }, [vendorId, onUnauthorized]);
  if (failure) return <div className="p-4 md:p-8"><Notice>{failure}</Notice></div>;
  if (!vendor) return <div className="m-8 h-80 rounded-xl bg-surface-container animate-pulse" />;
  return (
    <ScopeContext.Provider value={vendor}>
      <p className="flex items-center gap-2 px-4 md:px-8 py-2 border-b border-outline-variant bg-primary/5 font-body text-body-sm text-on-surface-variant">
        <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
        <span>
          <strong className="font-semibold text-on-surface">{vendor.name}</strong> ({vendor.org_name}) · you&apos;re editing as TINGO admin · changes are logged
        </span>
      </p>
      {children}
    </ScopeContext.Provider>
  );
}

/**
 * Super admins: start acting as a vendor, then load the vendor screens fresh
 * (a full load, so every view reads the new session state).
 */
export function useActAs() {
  return useCallback(async (vendorId: string, then = "/admin/orders") => {
    await adminApi.platform.actAs(vendorId);
    window.location.assign(new URL(then, window.location.origin).href);
  }, []);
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

const vendorNav = [
  { href: "/admin/orders", label: "Orders", icon: ReceiptText },
  { href: "/admin/products", label: "Products", icon: Package },
  { href: "/admin/store-page", label: "Store page", icon: Store },
  { href: "/admin/members", label: "Members", icon: Users },
];

const platformNav = [
  { href: "/admin/platform/orders", label: "All orders", icon: ReceiptText },
  { href: "/admin/platform/products", label: "All products", icon: Package },
  { href: "/admin/platform/orgs", label: "Organizations", icon: Building2 },
  { href: "/admin/platform/vendors", label: "Vendors", icon: Store },
  { href: "/admin/platform/users", label: "Members", icon: UserCog },
  { href: "/admin/platform/coupons", label: "Coupons", icon: TicketPercent },
  { href: "/admin/platform/categories", label: "Categories", icon: Tags },
  { href: "/admin/platform/shipping", label: "Shipping", icon: Truck },
  { href: "/admin/platform/developers", label: "Developer settings", icon: CodeXml },
  { href: "/admin/platform/audit", label: "Audit log", icon: ScrollText },
];

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

/** Shown on every screen while a super admin acts as a vendor. */
function ActingBanner({ vendor, org, expiresAt }: { vendor: string; org: string; expiresAt: string }) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  async function exit() {
    setBusy(true);
    try {
      await adminApi.exitActing();
      window.location.assign(new URL("/admin/platform/vendors", window.location.origin).href);
    } catch (err) {
      setFailure(errorMessage(err));
      setBusy(false);
    }
  }
  return (
    <div role="status" className="sticky top-0 z-20 bg-acting text-on-acting">
      <div className="flex flex-wrap md:flex-nowrap items-center gap-x-4 gap-y-2 px-4 md:px-6 py-2 md:py-0 md:h-12 font-body text-body-md">
        <p className="min-w-0 flex-1 md:truncate">
          Acting as <strong className="font-semibold">{vendor}</strong> <span className="opacity-80">({org})</span>
          <span className="opacity-80"> · changes are logged · ends {timeFmt.format(new Date(expiresAt))}</span>
        </p>
        {failure && <p className="font-semibold">{failure}</p>}
        <button
          type="button"
          onClick={exit}
          disabled={busy}
          className="inline-flex items-center h-9 px-4 rounded-lg bg-on-acting text-acting font-body text-label-lg font-semibold disabled:opacity-60"
        >
          {busy ? "Exiting…" : "Exit vendor view"}
        </button>
      </div>
    </div>
  );
}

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
  const [vendorId, setVendorId] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [noAccess, setNoAccess] = useState(false);

  useEffect(() => {
    let alive = true;
    adminApi
      .me()
      .then((m) => {
        if (!alive) return;
        const saved = localStorage.getItem(VENDOR_KEY);
        const vs = vendorsOf(m);
        setMe(m);
        setVendorId(vs.find((v) => v.id === saved)?.id ?? vs[0]?.id ?? null);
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

  const refresh = useCallback(async () => setMe(await adminApi.me()), []);

  async function signOut() {
    await adminApi.signOut().catch(() => undefined);
    // Full load: drop every cached admin view of this session.
    window.location.assign(new URL("/admin/login", window.location.origin).href);
  }

  function chooseVendor(id: string) {
    localStorage.setItem(VENDOR_KEY, id);
    setVendorId(id);
    // A detail page belongs to the previous vendor: go back to its list.
    const list = vendorNav.find((n) => pathname.startsWith(n.href + "/"));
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
  if (!me) {
    return <main className="flex-1 grid place-items-center p-8 text-on-surface-variant font-body">Loading…</main>;
  }
  const vendors = vendorsOf(me);
  const vendor = vendors.find((v) => v.id === vendorId) ?? null;
  const acting = me.acting;
  const onPlatform = pathname.startsWith("/admin/platform");
  // A super admin works on the platform screens, and on vendor screens only
  // while acting (then the platform screens are closed until they exit).
  const redirectTo = me.is_super_admin
    ? acting && onPlatform
      ? "/admin/orders"
      : !acting && !onPlatform
        ? "/admin/platform/orders"
        : null
    : null;
  if (redirectTo) {
    return <Redirect to={redirectTo} />;
  }
  if (!vendor && !me.is_super_admin) {
    return (
      <main className="flex-1 grid place-items-center p-8">
        <Notice tone="info">
          {me.orgs.length ? "Your organization has no vendors yet. Ask TINGO to add one." : "Your account is not part of any organization yet."}
        </Notice>
      </main>
    );
  }
  const navLink = ({ href, label, icon: Icon }: (typeof vendorNav)[number]) => {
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
    <AdminContext.Provider value={{ me, vendor, selectVendor: chooseVendor, refresh }}>
      {acting && <ActingBanner vendor={acting.vendor_name} org={acting.org_name} expiresAt={acting.expires_at} />}
      <div className="flex-1 flex flex-col md:flex-row min-h-screen">
        <aside className={`md:w-60 md:shrink-0 md:sticky ${acting ? "md:top-12 md:h-[calc(100vh-3rem)]" : "md:top-0 md:h-screen"} border-b md:border-b-0 md:border-r border-outline-variant bg-surface-container-lowest flex flex-col`}>
          <div className="px-6 py-5">
            <AdminLogo />
          </div>
          {vendor && vendors.length > 1 ? (
            <div className="px-4 pb-3">
              <label htmlFor="vendor" className="block mb-1 px-2 font-body text-label-sm text-on-surface-variant">
                Vendor
              </label>
              <select
                id="vendor"
                value={vendor.id}
                onChange={(e) => chooseVendor(e.target.value)}
                className="w-full h-10 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 font-body text-body-md"
              >
                {me.orgs
                  .filter((o) => o.vendors.length > 0)
                  .map((o) => (
                    <optgroup key={o.id} label={o.name}>
                      {o.vendors.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                          {v.active ? "" : " (inactive)"}
                        </option>
                      ))}
                    </optgroup>
                  ))}
              </select>
            </div>
          ) : (
            vendor && (
              <p className="px-6 pb-3 font-body text-body-sm text-on-surface-variant">
                <span className="block font-semibold text-on-surface">{vendor.name}</span>
                {vendor.org_name}
              </p>
            )
          )}
          <nav className="px-4 flex md:flex-col gap-1 overflow-x-auto no-scrollbar" aria-label="Admin">
            {vendor && vendorNav.map(navLink)}
            {me.is_super_admin && !acting && (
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
          {children}
        </main>
      </div>
    </AdminContext.Provider>
  );
}

function Redirect({ to }: { to: string }) {
  const router = useRouter();
  useEffect(() => router.replace(to), [router, to]);
  return <main className="flex-1 grid place-items-center p-8 text-on-surface-variant font-body">Loading…</main>;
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
