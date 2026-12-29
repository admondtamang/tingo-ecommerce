"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { authApi, errorMessage } from "@/lib/api";
import { apiFailure, type FieldErrors } from "@/lib/form";
import { money, orderStatus } from "@/lib/format";
import { PER_PAGE } from "@/lib/shop";
import type { AccountOrder, ListResponse } from "@/lib/types";
import { useLoadMore } from "@/lib/use-load-more";
import { hardNavigate, useAccount } from "../account-provider";
import { Button, ButtonLink } from "../ds/button";
import { Card } from "../ds/card";
import { EmptyState } from "../ds/empty-state";
import { PasswordField, TextField } from "../ds/field";
import { ArrowRight2, Box, Element3, LogoutCurve } from "../ds/icons";
import { InlineAlert } from "../ds/inline-alert";
import { Skeleton } from "../ds/spinner";
import { ThemeToggle } from "../ds/theme-toggle";
import { LoadMore } from "../load-more";
import { AddressBook } from "./address-book";

const ordersPage = (page: number) => authApi.orders({ page, per_page: PER_PAGE });
const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

export function AccountView() {
  const router = useRouter();
  const { account, refresh } = useAccount();
  const [orders, setOrders] = useState<ListResponse<AccountOrder> | null>(null);
  const [ordersError, setOrdersError] = useState<string | null>(null);

  useEffect(() => {
    if (account === null) router.replace("/account/login?next=/account");
  }, [account, router]);

  useEffect(() => {
    if (!account) return;
    let alive = true;
    ordersPage(1).then(
      (o) => alive && setOrders(o),
      (e) => alive && setOrdersError(errorMessage(e)),
    );
    return () => {
      alive = false;
    };
  }, [account]);

  if (!account) return <Skeleton className="h-96" />;

  async function signOut() {
    await authApi.logout().catch(() => undefined);
    hardNavigate("/");
  }

  return (
    <div className="flex flex-col gap-6 font-sans text-body-1 text-body">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-heading text-h4 text-heading">Your account</h1>
          <p className="text-muted">{account.email}</p>
        </div>
        <div className="flex gap-2">
          {account.is_admin && (
            <ButtonLink href="/admin" variant="secondary" icon={Element3}>
              Admin
            </ButtonLink>
          )}
          <Button variant="secondary" icon={LogoutCurve} onClick={signOut}>
            Sign out
          </Button>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_380px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card as="section" className="flex min-w-0 flex-col gap-4" aria-labelledby="orders-h">
            <h2 id="orders-h" className="font-heading text-h6 text-heading">
              Orders
            </h2>
            {ordersError && <InlineAlert tone="error" live>{ordersError}</InlineAlert>}
            {orders === null && !ordersError && <Skeleton className="h-24" />}
            {orders?.total === 0 && (
              <EmptyState
                small
                as="h3"
                icon={Box}
                title="No orders yet"
                actions={
                  <ButtonLink href="/" variant="secondary" size="sm">
                    Start shopping
                  </ButtonLink>
                }
              >
                Your orders and where they are will show here.
              </EmptyState>
            )}
            {orders && orders.total > 0 && <OrderList first={orders} />}
          </Card>
          <AddressBook />
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          <ProfileForm name={account.name} onSaved={refresh} />
          <PasswordForm />
          <Card as="section" className="flex flex-col gap-4">
            <h2 className="font-heading text-h6 text-heading">Appearance</h2>
            <ThemeToggle />
          </Card>
        </div>
      </div>
    </div>
  );
}

/** The newest orders; older ones load while scrolling. */
function OrderList({ first }: { first: ListResponse<AccountOrder> }) {
  const { rows, rowsRef, more } = useLoadMore({ id: "orders", first, load: ordersPage, rowKey: (o) => o.number });
  return (
    <>
      <ul ref={rowsRef} className="flex flex-col divide-y divide-divider">
        {rows.map((o) => (
          <li key={o.number}>
            <Link href={`/orders/${o.number}`} className="-mx-2 flex items-center gap-4 rounded-lg px-2 py-3 hover:bg-surface-muted focus-ring">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-heading tabular-nums">{o.number}</span>
                <span className="block text-muted">
                  {dateFmt.format(new Date(o.created_at))} · {o.item_count} item{o.item_count === 1 ? "" : "s"} · {orderStatus(o.statuses)}
                </span>
              </span>
              <span className="text-heading tabular-nums">{money(o.total, o.currency)}</span>
              <ArrowRight2 className="size-4 text-icon-default" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      <LoadMore more={more} noun="orders" />
    </>
  );
}

function ProfileForm({ name: initial, onSaved }: { name: string; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [note, setNote] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setNote(null);
    try {
      await authApi.updateName(name.trim());
      setErrors({});
      await onSaved();
      setNote({ tone: "success", text: "Saved." });
    } catch (err) {
      const f = apiFailure(err);
      setErrors(f.fields);
      setNote({ tone: "error", text: f.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <h2 className="font-heading text-h6 text-heading">Profile</h2>
        <TextField id="name" label="Name" autoComplete="name" value={name} onChange={setName} error={errors.name} />
        {note && <InlineAlert tone={note.tone} live>{note.text}</InlineAlert>}
        <Button type="submit" variant="secondary" className="self-start" pending={busy} disabled={name.trim() === initial}>
          Save name
        </Button>
      </form>
    </Card>
  );
}

function PasswordForm() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [note, setNote] = useState<{ tone: "success" | "error"; text: string } | null>(null);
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
      setNote({ tone: "success", text: "Password changed. Other devices were signed out." });
    } catch (err) {
      const f = apiFailure(err);
      setErrors(f.fields);
      setNote({ tone: "error", text: f.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <h2 className="font-heading text-h6 text-heading">Password</h2>
        <PasswordField id="current-password" label="Current password" autoComplete="current-password" value={current} onChange={setCurrent} error={errors.current_password} />
        <PasswordField id="new-password" label="New password" autoComplete="new-password" value={next} onChange={setNext} error={errors.new_password} hint="At least 10 characters." />
        {note && <InlineAlert tone={note.tone} live>{note.text}</InlineAlert>}
        <Button type="submit" variant="secondary" className="self-start" pending={busy} disabled={!current || !next}>
          Change password
        </Button>
      </form>
    </Card>
  );
}
