"use client";

import Image from "next/image";
import Link from "next/link";
import { use, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Ban, CircleCheck, Truck } from "lucide-react";
import { adminApi, errorMessage } from "@/lib/api";
import { addressLines, carrierName, isRemote, money, sameBilling, shippingMethodLabel } from "@/lib/format";
import type { AdminOrderDetail, Carrier, VendorOrderStatus } from "@/lib/types";
import { TextField, apiFailure } from "../form";
import { TrackingInfo } from "../tracking-info";
import { Notice, cls } from "../ui";
import { AdminHeader, StatusBadge, useVendor, useVendorLinks } from "./admin-shell";
import { OrderHistory } from "./order-history";
import { adminKeys } from "./query-keys";

const actions: Record<VendorOrderStatus, { label: string; icon: typeof Truck; danger?: boolean }> = {
  out_for_delivery: { label: "Mark out for delivery", icon: Truck },
  collected: { label: "Mark cash collected", icon: CircleCheck },
  cancelled: { label: "Cancel and restock", icon: Ban, danger: true },
  pending: { label: "Mark pending", icon: Truck },
};

export function OrderDetailView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const vendor = useVendor();
  const links = useVendorLinks();
  const qc = useQueryClient();
  const key = adminKeys.vendorItem(vendor.id, "order", id);
  const query = useQuery({
    queryKey: key,
    queryFn: () => adminApi.order(vendor.id, id),
    // The worker sends within seconds; show the result without a reload.
    refetchInterval: (q) => (q.state.data?.timeline.some((e) => e.kind === "email" && e.state === "sending") ? 5000 : false),
  });
  const order = query.data;
  const update = useMutation({
    mutationFn: (status: VendorOrderStatus) => adminApi.setOrderStatus(vendor.id, id, status),
    onSuccess: (o) => qc.setQueryData(key, o),
    // Lists, counts and stock (a cancel restocks) change; on a refusal, someone may have changed it first.
    onSettled: () => qc.invalidateQueries({ queryKey: adminKeys.all }),
  });
  const failure = update.error ? errorMessage(update.error) : query.error ? errorMessage(query.error) : null;
  const busy = update.isPending;

  function move(status: VendorOrderStatus) {
    if (status === "cancelled" && !confirm("Cancel this order and put its items back in stock?")) return;
    update.mutate(status);
  }

  const a = order?.shipping_address;
  return (
    <>
      <AdminHeader title={order ? <span className="font-mono">#{order.number}</span> : "Order"}>
        <Link href={links.orders} className={cls.btnSecondary}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          All orders
        </Link>
      </AdminHeader>
      <div className="p-4 md:p-8 flex flex-col gap-5 max-w-[1100px]">
        {failure && <Notice>{failure}</Notice>}
        {!order && !failure && <div className="h-80 rounded-xl bg-surface-container animate-pulse" />}
        {order && (
          <div className="grid gap-5 lg:grid-cols-[1fr_320px] lg:grid-rows-[auto_1fr] items-start">
            <section className={`${cls.card} min-w-0 p-6 flex flex-col gap-4`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-title-lg font-semibold">{order.vendor_name}</h2>
                <StatusBadge status={order.status} />
              </div>
              <ul className="flex flex-col divide-y divide-outline-variant">
                {order.items.map((it) => (
                  <li key={it.id} className="flex items-center gap-4 py-3">
                    <Image src={it.image_url} unoptimized={isRemote(it.image_url)} alt="" width={56} height={56} className="size-14 rounded-lg object-cover bg-surface-container" />
                    <div className="min-w-0 flex-1">
                      <p className="font-body text-label-lg font-semibold truncate">{it.title}</p>
                      <p className="font-body text-body-sm text-on-surface-variant">
                        {it.color} · Size {it.size} · <span className="font-mono">{it.sku}</span>
                      </p>
                    </div>
                    <p className="text-right font-body text-body-sm text-on-surface-variant whitespace-nowrap">
                      {it.quantity} × {money(it.unit_price_cents, order.currency)}
                      <span className={`block text-on-surface ${cls.price}`}>{money(it.line_total_cents, order.currency)}</span>
                    </p>
                  </li>
                ))}
              </ul>
              <dl className="flex flex-col gap-2 pt-3 border-t border-outline-variant font-body text-body-md">
                <div className="flex justify-between">
                  <dt className="text-on-surface-variant">Subtotal</dt>
                  <dd className={cls.price}>{money(order.subtotal_cents, order.currency)}</dd>
                </div>
                {order.discount_cents > 0 && (
                  <div className="flex justify-between">
                    <dt className="text-on-surface-variant">Discount share{order.coupon_code && ` (${order.coupon_code})`}</dt>
                    <dd className={`${cls.price} text-success`}>−{money(order.discount_cents, order.currency)}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <dt className="text-on-surface-variant">Shipping ({shippingMethodLabel(order.shipping_method, order.delivery_area)})</dt>
                  <dd className={cls.price}>{order.shipping_cents === 0 ? "Free" : money(order.shipping_cents, order.currency)}</dd>
                </div>
                <div className="flex justify-between font-semibold">
                  <dt>Collect on delivery</dt>
                  <dd className={cls.price}>{money(order.total_cents, order.currency)}</dd>
                </div>
                <div className="flex justify-between text-body-sm text-on-surface-variant">
                  <dt>Platform commission</dt>
                  <dd className={cls.price}>{money(order.commission_cents, order.currency)}</dd>
                </div>
              </dl>
            </section>

            <aside className="min-w-0 flex flex-col gap-5 lg:row-span-2">
              <section className={`${cls.card} p-6 flex flex-col gap-3`}>
                <h2 className={cls.label}>Update status</h2>
                {order.next_statuses.length === 0 && (
                  <p className="font-body text-body-sm text-on-surface-variant">This order is final; no further changes.</p>
                )}
                {order.next_statuses.map((s) => {
                  const { label, icon: Icon, danger } = actions[s];
                  return (
                    <button
                      key={s}
                      type="button"
                      disabled={busy}
                      onClick={() => move(s)}
                      className={danger ? `${cls.btnSecondary} text-error` : `${cls.btnPrimary} h-10`}
                    >
                      <Icon className="size-4" aria-hidden="true" />
                      {label}
                    </button>
                  );
                })}
              </section>
              <TrackingCard order={order} queryKey={key} />
              <section className={`${cls.card} p-6 flex flex-col gap-1 font-body text-body-md`}>
                <h2 className={`${cls.label} mb-1`}>Customer</h2>
                <p>{order.customer_name}</p>
                {order.email && <p className="text-on-surface-variant break-all">{order.email}</p>}
                {order.phone && <p className="text-on-surface-variant">{order.phone}</p>}
                <CustomerOrders order={order} listHref={links.customerOrders(order.email ?? order.phone ?? "")} />
                {a && (
                  <>
                    <h3 className="mt-3 text-label-md font-semibold text-on-surface-variant">Shipping</h3>
                    <p>
                      {addressLines(a).map((l) => (
                        <span key={l} className="block">{l}</span>
                      ))}
                    </p>
                    <p className="text-body-sm text-on-surface-variant">By {shippingMethodLabel(order.shipping_method, order.delivery_area)}</p>
                  </>
                )}
                {a && order.billing_address && (
                  <>
                    <h3 className="mt-3 text-label-md font-semibold text-on-surface-variant">Billing</h3>
                    {sameBilling(order.customer_name, a, order.billing_address) ? (
                      <p className="text-on-surface-variant">Same as shipping</p>
                    ) : (
                      <p>
                        {[order.billing_address.name, ...addressLines(order.billing_address)].map((l) => (
                          <span key={l} className="block">{l}</span>
                        ))}
                      </p>
                    )}
                  </>
                )}
                {order.note && (
                  <p className="mt-2 rounded-lg bg-surface-container-low px-3 py-2 text-body-sm">
                    <span className="font-semibold">Note:</span> {order.note}
                  </p>
                )}
                <p className="mt-2 text-body-sm text-on-surface-variant">
                  Placed {new Date(order.created_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                </p>
              </section>
            </aside>
            <OrderHistory order={order} queryKey={key} />
          </div>
        )}
      </div>
    </>
  );
}

/** How this customer's other orders ended: worth a look before sending a cash order. */
function CustomerOrders({ order, listHref }: { order: AdminOrderDetail; listHref: string }) {
  const h = order.customer_history;
  if (h.orders === 0) return <p className="mt-2 text-body-sm text-on-surface-variant">No other orders from this customer.</p>;
  const cancelled = h.cancelled - h.came_back;
  const parts = [
    h.collected && `${h.collected} collected`,
    h.came_back && `${h.came_back} came back`,
    cancelled && `${cancelled} cancelled`,
    h.open && `${h.open} open`,
  ].filter(Boolean);
  return (
    <div className="mt-2 rounded-lg bg-surface-container-low px-3 py-2 text-body-sm">
      <p>
        <span className="font-semibold">
          {h.orders} other {h.orders === 1 ? "order" : "orders"}:
        </span>{" "}
        {parts.join(", ")}
      </p>
      <p className="text-on-surface-variant">Same account, email or phone.</p>
      <Link href={listHref} className="font-semibold text-primary hover:underline">
        See their orders
      </Link>
    </div>
  );
}

// shortcut: the only carrier there is; a second one needs a choice in this card.
const carrier: Carrier = "ups";

/** The package's tracking number, editable until the order is final, and what the carrier last said about it. */
function TrackingCard({ order, queryKey }: { order: AdminOrderDetail; queryKey: readonly string[] }) {
  const qc = useQueryClient();
  const saved = order.tracking?.number ?? "";
  /** null: show the saved number. A refetch never touches what is being typed. */
  const [typed, setTyped] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (tracking_number: string) => adminApi.setTracking(order.vendor_id, order.id, { carrier, tracking_number }),
    onSuccess: (o) => {
      qc.setQueryData(queryKey, o);
      setTyped(null);
    },
    // On a refusal, someone may have moved the order to a final status first.
    onSettled: () => qc.invalidateQueries({ queryKey }),
  });
  const failure = save.error ? apiFailure(save.error) : null;
  const editable = order.next_statuses.length > 0;
  if (!editable && !order.tracking && !failure) return null;

  const value = typed ?? saved;
  return (
    <section className={`${cls.card} p-6 flex flex-col gap-3`}>
      <h2 className={cls.label}>{carrierName[carrier]} tracking</h2>
      {editable && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(value);
          }}
          className="flex flex-col gap-3"
        >
          <TextField
            id="tracking_number"
            label="Tracking number"
            autoComplete="off"
            spellCheck={false}
            readOnly={save.isPending}
            value={value}
            onChange={setTyped}
            error={failure?.fields.tracking_number}
            hint={`1Z and 16 letters or digits. Save it empty to remove the number.${
              order.status === "pending" && order.email ? " Add it before you mark the order out for delivery, and the customer's email includes it." : ""
            }`}
          />
          <button type="submit" className={cls.btnSecondary} disabled={save.isPending || value === saved}>
            {save.isPending ? "Saving…" : "Save"}
          </button>
        </form>
      )}
      {failure && !failure.fields.tracking_number && <Notice>{failure.message}</Notice>}
      {save.isSuccess && typed === null && <Notice tone="info">{saved ? "Saved." : "Tracking number removed."}</Notice>}
      {order.tracking && <TrackingInfo tracking={order.tracking} />}
    </section>
  );
}
