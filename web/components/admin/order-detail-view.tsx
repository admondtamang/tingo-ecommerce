"use client";

import Image from "next/image";
import Link from "next/link";
import { use, useEffect, useState } from "react";
import { ArrowLeft, Ban, CircleCheck, Truck } from "lucide-react";
import { adminApi, errorMessage } from "@/lib/api";
import { isRemote, money } from "@/lib/format";
import type { AdminOrderDetail, VendorOrderStatus } from "@/lib/types";
import { Notice, cls } from "../ui";
import { AdminHeader, StatusBadge, useVendor, useVendorLinks, useOnUnauthorized } from "./admin-shell";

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
  const onUnauthorized = useOnUnauthorized();
  const [order, setOrder] = useState<AdminOrderDetail | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    adminApi
      .order(vendor.id, id)
      .then((o) => alive && setOrder(o))
      .catch((err) => alive && !onUnauthorized(err) && setFailure(errorMessage(err)));
    return () => {
      alive = false;
    };
  }, [vendor.id, id, onUnauthorized]);

  async function move(status: VendorOrderStatus) {
    if (status === "cancelled" && !confirm("Cancel this order and put its items back in stock?")) return;
    setBusy(true);
    setFailure(null);
    try {
      setOrder(await adminApi.setOrderStatus(vendor.id, id, status));
    } catch (err) {
      if (!onUnauthorized(err)) setFailure(errorMessage(err));
      // Someone else may have changed it: show the current state.
      adminApi.order(vendor.id, id).then(setOrder, () => undefined);
    } finally {
      setBusy(false);
    }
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
          <div className="grid gap-5 lg:grid-cols-[1fr_320px] items-start">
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
                      {it.quantity} × {money(it.unit_price_cents)}
                      <span className={`block text-on-surface ${cls.price}`}>{money(it.line_total_cents)}</span>
                    </p>
                  </li>
                ))}
              </ul>
              <dl className="flex flex-col gap-2 pt-3 border-t border-outline-variant font-body text-body-md">
                <div className="flex justify-between">
                  <dt className="text-on-surface-variant">Subtotal</dt>
                  <dd className={cls.price}>{money(order.subtotal_cents)}</dd>
                </div>
                {order.discount_cents > 0 && (
                  <div className="flex justify-between">
                    <dt className="text-on-surface-variant">Discount share{order.coupon_code && ` (${order.coupon_code})`}</dt>
                    <dd className={`${cls.price} text-success`}>−{money(order.discount_cents)}</dd>
                  </div>
                )}
                <div className="flex justify-between font-semibold">
                  <dt>Collect on delivery</dt>
                  <dd className={cls.price}>{money(order.total_cents)}</dd>
                </div>
                <div className="flex justify-between text-body-sm text-on-surface-variant">
                  <dt>Platform commission</dt>
                  <dd className={cls.price}>{money(order.commission_cents)}</dd>
                </div>
              </dl>
            </section>

            <aside className="min-w-0 flex flex-col gap-5">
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
              <section className={`${cls.card} p-6 flex flex-col gap-1 font-body text-body-md`}>
                <h2 className={`${cls.label} mb-1`}>Customer</h2>
                <p>{order.customer_name}</p>
                {order.email && <p className="text-on-surface-variant break-all">{order.email}</p>}
                {order.phone && <p className="text-on-surface-variant">{order.phone}</p>}
                {a && (
                  <p className="mt-2">
                    {a.line1}
                    <br />
                    {a.city}, {a.postal_code}
                  </p>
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
          </div>
        )}
      </div>
    </>
  );
}
