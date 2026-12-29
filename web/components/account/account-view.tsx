"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ChevronRight, LayoutDashboard, LogOut, Package } from "lucide-react";
import { authApi, errorMessage } from "@/lib/api";
import { money } from "@/lib/format";
import type { AccountOrder, VendorOrderStatus } from "@/lib/types";
import { hardNavigate, useAccount } from "../account-provider";
import { PasswordField, TextField, apiFailure, type FieldErrors } from "../form";
import { AddressBook } from "./address-book";
import { Notice, cls } from "../ui";

const statusText: Record<VendorOrderStatus, string> = {
  pending: "Preparing",
  out_for_delivery: "Out for delivery",
  collected: "Delivered",
  cancelled: "Cancelled",
};

/** One label for an order whose packages may be in different states. */
function orderStatus(statuses: VendorOrderStatus[]): string {
  if (statuses.length === 1) return statusText[statuses[0]];
  const open = statuses.filter((s) => s !== "cancelled" && s !== "collected");
  if (open.length === 0) return statuses.includes("collected") ? "Delivered" : "Cancelled";
  return statuses.includes("out_for_delivery") ? "Partly out for delivery" : "Preparing";
}

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

export function AccountView() {
  const router = useRouter();
  const { account, refresh } = useAccount();
  const [orders, setOrders] = useState<AccountOrder[] | null>(null);
  const [ordersError, setOrdersError] = useState<string | null>(null);

  useEffect(() => {
    if (account === null) router.replace("/account/login?next=/account");
  }, [account, router]);

  useEffect(() => {
    if (!account) return;
    let alive = true;
    authApi.orders().then(
      (o) => alive && setOrders(o),
      (e) => alive && setOrdersError(errorMessage(e)),
    );
    return () => {
      alive = false;
    };
  }, [account]);

  if (!account) return <div className="h-96 rounded-xl bg-surface-container animate-pulse" />;

  async function signOut() {
    await authApi.logout().catch(() => undefined);
    hardNavigate("/");
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-headline-lg font-bold">Your account</h1>
          <p className="font-body text-body-md text-on-surface-variant">{account.email}</p>
        </div>
        <div className="flex gap-2">
          {account.is_admin && (
            <Link href="/admin" className={cls.btnSecondary}>
              <LayoutDashboard className="size-[18px]" aria-hidden="true" />
              Admin
            </Link>
          )}
          <button type="button" onClick={signOut} className={cls.btnSecondary}>
            <LogOut className="size-[18px]" aria-hidden="true" />
            Sign out
          </button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px] items-start">
        <div className="flex flex-col gap-6 min-w-0">
        <section className={`${cls.card} p-5 md:p-6 flex flex-col gap-4 min-w-0`} aria-labelledby="orders-h">
          <h2 id="orders-h" className="text-headline-md font-semibold">
            Orders
          </h2>
          {ordersError && <Notice>{ordersError}</Notice>}
          {orders === null && !ordersError && <div className="h-24 rounded-lg bg-surface-container animate-pulse" />}
          {orders?.length === 0 && (
            <div className="flex flex-col items-start gap-3 py-4">
              <p className="font-body text-body-md text-on-surface-variant">No orders yet.</p>
              <Link href="/" className={cls.btnSecondary}>
                <Package className="size-[18px]" aria-hidden="true" />
                Start shopping
              </Link>
            </div>
          )}
          {orders && orders.length > 0 && (
            <ul className="flex flex-col divide-y divide-outline-variant">
              {orders.map((o) => (
                <li key={o.number}>
                  <Link
                    href={`/orders/${o.number}`}
                    className="flex items-center gap-4 py-3 -mx-2 px-2 rounded-lg hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <span className="flex-1 min-w-0">
                      <span className="block font-mono text-mono-md font-semibold">{o.number}</span>
                      <span className="block font-body text-body-sm text-on-surface-variant">
                        {dateFmt.format(new Date(o.created_at))} · {o.item_count} item{o.item_count === 1 ? "" : "s"} · {orderStatus(o.statuses)}
                      </span>
                    </span>
                    <span className={cls.price}>{money(o.total, o.currency)}</span>
                    <ChevronRight className="size-[18px] text-on-surface-variant" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <AddressBook />
        </div>

        <div className="flex flex-col gap-6 min-w-0">
          <ProfileForm name={account.name} onSaved={refresh} />
          <PasswordForm />
        </div>
      </div>
    </div>
  );
}

function ProfileForm({ name: initial, onSaved }: { name: string; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [note, setNote] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      await authApi.updateName(name.trim());
      setErrors({});
      await onSaved();
      setNote({ tone: "info", text: "Saved." });
    } catch (err) {
      const f = apiFailure(err);
      setErrors(f.fields);
      setNote({ tone: "error", text: f.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`}>
      <h2 className="text-headline-md font-semibold">Profile</h2>
      <TextField id="name" label="Name" autoComplete="name" value={name} onChange={setName} error={errors.name} />
      {note && <Notice tone={note.tone}>{note.text}</Notice>}
      <button type="submit" className={cls.btnSecondary} disabled={busy || name.trim() === initial}>
        {busy ? "Saving…" : "Save name"}
      </button>
    </form>
  );
}

function PasswordForm() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [note, setNote] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      await authApi.changePassword(current, next);
      setErrors({});
      setCurrent("");
      setNext("");
      setNote({ tone: "info", text: "Password changed. Other devices were signed out." });
    } catch (err) {
      const f = apiFailure(err);
      setErrors(f.fields);
      setNote({ tone: "error", text: f.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`}>
      <h2 className="text-headline-md font-semibold">Password</h2>
      <PasswordField id="current-password" label="Current password" autoComplete="current-password" value={current} onChange={setCurrent} error={errors.current_password} />
      <PasswordField id="new-password" label="New password" autoComplete="new-password" value={next} onChange={setNext} error={errors.new_password} hint="At least 10 characters." />
      {note && <Notice tone={note.tone}>{note.text}</Notice>}
      <button type="submit" className={cls.btnSecondary} disabled={busy || !current || !next}>
        {busy ? "Saving…" : "Change password"}
      </button>
    </form>
  );
}
