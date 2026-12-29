"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { navPath } from "@/lib/admin-nav";
import { ApiRequestError, adminApi, errorMessage } from "@/lib/api";
import type { AdminCurrentVendor, AdminMe } from "@/lib/types";
import { vendorSiteUrl } from "@/lib/vendor-sites";
import { Badge } from "../ds/badge";
import { Button, ButtonLink } from "../ds/button";
import { Card } from "../ds/card";
import { cx } from "../ds/cx";
import { EmptyState } from "../ds/empty-state";
import { Box, Lock1, People, ReceiptText, Setting2, ShieldTick, Shop, TicketDiscount } from "../ds/icons";
import { InlineAlert } from "../ds/inline-alert";
import { LayoutHeader, type Crumb } from "../ds/layout-header";
import { Logo } from "../ds/logo";
import { OrgSwitcher } from "../ds/org-switcher";
import { SidebarNav, SidebarPanel, useRail, type NavSection } from "../ds/sidebar-nav";
import { Skeleton } from "../ds/spinner";
import { UserMenu } from "../ds/user-menu";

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
      /** Super admins only: the list a vendor's members were opened from. */
      orgs: "/admin/platform/orgs",
      customerOrders: (contact: string) => `/admin/platform/orders?${new URLSearchParams({ q: contact, vendor_id: scoped.id })}`,
    };
  }
  return {
    orders: "/admin/orders",
    products: "/admin/products",
    order: (id: string) => `/admin/orders/${id}`,
    product: (id: string) => `/admin/products/${id}`,
    primaryOrder: undefined,
    orgs: undefined,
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
  if (failure) return <InlineAlert tone="error" live title="Couldn't open this vendor" className="m-4 md:m-8">{failure}</InlineAlert>;
  if (!vendor) return <PageSkeleton />;
  return (
    <ScopeContext.Provider value={vendor}>
      <p className="flex items-center gap-2 border-b border-info/60 bg-info-subtle px-4 py-2 font-sans text-body-1 text-body md:px-5">
        <ShieldTick className="size-5 shrink-0 text-info-strong" aria-hidden="true" />
        <span>
          <strong className="font-semibold text-heading">{vendor.name}</strong> ({vendor.org_name}) · you&apos;re editing as TINGO admin · changes are logged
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
  { href: "/admin/products", label: "Products", icon: Box },
  { href: "/admin/store-page", label: "Store page", icon: Shop },
  { href: "/admin/members", label: "Members", icon: People },
];

const platformNav: NavSection["items"] = [
  { href: "/admin/platform/orders", label: "All orders", icon: ReceiptText },
  {
    label: "Catalog",
    icon: Box,
    items: [
      { href: "/admin/platform/products", label: "All products" },
      { href: "/admin/platform/categories", label: "Categories" },
    ],
  },
  { href: "/admin/platform/coupons", label: "Coupons", icon: TicketDiscount },
  {
    label: "Accounts",
    icon: People,
    items: [
      { href: "/admin/platform/orgs", label: "Organizations" },
      { href: "/admin/platform/vendors", label: "Vendors" },
      { href: "/admin/platform/users", label: "Members" },
    ],
  },
  {
    label: "Settings",
    icon: Setting2,
    items: [
      { href: "/admin/platform/shipping", label: "Shipping" },
      { href: "/admin/platform/developers", label: "Developer settings" },
      { href: "/admin/platform/audit", label: "Audit log" },
    ],
  },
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
    <div role="status" className="flex min-h-12 items-center gap-4 bg-warning px-4 py-2 text-on-warning md:h-12 md:px-5 md:py-0">
      <p className="min-w-0 flex-1 md:truncate">
        Acting as <strong className="font-semibold">{vendor}</strong> ({org}) · changes are logged · ends {timeFmt.format(new Date(expiresAt))}
      </p>
      {failure && <p className="font-semibold">{failure}</p>}
      <Button variant="neutral" size="sm" onClick={exit} pending={busy}>Exit vendor view</Button>
    </div>
  );
}

/** The whole page while there is no shell to show: loading, no access, no vendor. */
const page = "flex min-h-screen flex-1 bg-surface-muted font-sans text-body-1 text-body";

function Message({ children }: { children: React.ReactNode }) {
  return (
    <main className={cx(page, "items-center justify-center p-4")}>
      <div className="w-full max-w-120">{children}</div>
    </main>
  );
}

function PageSkeleton() {
  return (
    <div className="flex flex-col gap-4 p-4 md:p-8">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-80" />
    </div>
  );
}

/** The shell's outline, also while the session is read. */
export function AdminLoading() {
  const rail = useRail();
  return (
    <main className={page}>
      <span role="status" className="sr-only">Loading…</span>
      <div className={cx("hidden shrink-0 flex-col gap-4 border-r border-divider bg-surface-raised p-3 md:flex", rail ? "w-16" : "w-55")}>
        <Skeleton className="h-8" />
        <Skeleton className="h-10.5" />
        <Skeleton className="h-48" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="h-15 border-b border-divider bg-surface-raised" />
        <PageSkeleton />
      </div>
    </main>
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
  const [menuOpen, setMenuOpen] = useState(false);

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
    setMenuOpen(false);
    // A detail page belongs to the previous vendor: go back to its list.
    const list = vendorNav.find((n) => pathname.startsWith(n.href + "/"));
    if (list) router.push(list.href);
  }

  if (noAccess) {
    return (
      <Message>
        <Card>
          <EmptyState
            as="h1"
            icon={Lock1}
            tone="neutral"
            title="No admin access"
            actions={
              <>
                <ButtonLink href="/" variant="secondary">Go to the store</ButtonLink>
                <Button onClick={signOut}>Sign in as someone else</Button>
              </>
            }
          >
            You&apos;re signed in with an account that has no admin access.
          </EmptyState>
        </Card>
      </Message>
    );
  }

  if (failure) return <Message><InlineAlert tone="error" live title="Couldn't open the admin">{failure}</InlineAlert></Message>;
  if (!me) return <AdminLoading />;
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
      <Message>
        <Card>
          <EmptyState as="h1" icon={Shop} tone="neutral" title={me.orgs.length ? "No vendors yet" : "No organization yet"}>
            {me.orgs.length ? "Your organization has no vendors yet. Ask TINGO to add one." : "Your account is not part of any organization yet."}
          </EmptyState>
        </Card>
      </Message>
    );
  }

  const sections: NavSection[] = [];
  if (vendor) sections.push({ items: vendorNav });
  if (me.is_super_admin && !acting) sections.push({ items: platformNav });
  const logo = (rail: boolean) => (
    <Link href={vendor ? "/admin/orders" : "/admin/platform/orders"} className={cx("mx-auto flex h-8 items-center rounded-md focus-ring", !rail && "ml-0 px-1")}>
      <Logo word="TINGO Admin" mark={rail} />
    </Link>
  );
  const nav = {
    label: "Admin",
    sections,
    path: navPath(pathname),
    top: (rail: boolean) => (
      <>
        {logo(rail)}
        {vendor && (
          <OrgSwitcher
            label="Switch vendor"
            value={vendor.id}
            onChange={chooseVendor}
            rail={rail}
            groups={me.orgs
              .filter((o) => o.vendors.length > 0)
              .map((o) => ({ label: o.name, orgs: o.vendors.map((v) => ({ id: v.id, name: v.active ? v.name : `${v.name} (inactive)`, note: new URL(vendorSiteUrl(v.slug)).host })) }))}
          />
        )}
      </>
    ),
    bottom: (rail: boolean) => (
      <UserMenu
        name={me.name}
        email={me.email}
        role={me.is_super_admin ? "Super admin" : undefined}
        links={[{ href: "/", label: "View store", icon: Shop }]}
        onSignOut={signOut}
        rail={rail}
      />
    ),
  };

  return (
    <AdminContext.Provider value={{ me, vendor, selectVendor: chooseVendor, refresh }}>
      {/* --shell-top: the height of the banner, below which the sidebar and the page's header stay. */}
      <div className={cx("flex min-h-screen flex-1 flex-col bg-surface-muted font-sans text-body-1 text-body", acting && "md:[--shell-top:3rem]")}>
        <div className="sticky top-0 z-30">
          {acting && <ActingBanner vendor={acting.vendor_name} org={acting.org_name} expiresAt={acting.expires_at} />}
          <div className="flex h-14 items-center gap-1 border-b border-divider bg-surface-raised px-2 md:hidden">
            <SidebarPanel {...nav} open={menuOpen} onOpenChange={setMenuOpen} />
            {logo(false)}
          </div>
        </div>
        <div className="flex flex-1">
          <SidebarNav {...nav} className="sticky top-[var(--shell-top,0px)] z-20 hidden h-[calc(100dvh-var(--shell-top,0px))] md:flex" />
          <main className="min-w-0 flex-1">{children}</main>
        </div>
      </div>
    </AdminContext.Provider>
  );
}

function Redirect({ to }: { to: string }) {
  const router = useRouter();
  useEffect(() => router.replace(to), [router, to]);
  return <AdminLoading />;
}

/** The bar on top of every screen, then its title. `crumbs`: the pages above this one, from the section down. */
export function AdminHeader({ title, crumbs, children }: { title: React.ReactNode; crumbs?: Crumb[]; children?: React.ReactNode }) {
  return (
    <>
      <LayoutHeader crumbs={crumbs} current={title}>{children}</LayoutHeader>
      <h1 className="mx-auto w-full max-w-430 px-4 pt-4 text-h4 wrap-anywhere md:px-6 md:pt-6 md:text-h3 lg:px-8">{title}</h1>
    </>
  );
}

const statusVariant = { pending: "warning", out_for_delivery: "info", collected: "success", cancelled: "secondary" } as const;

export const statusLabel = {
  pending: "Pending",
  out_for_delivery: "Out for delivery",
  collected: "Collected",
  cancelled: "Cancelled",
} as const;

export function StatusBadge({ status }: { status: keyof typeof statusVariant }) {
  return <Badge variant={statusVariant[status]}>{statusLabel[status]}</Badge>;
}
