"use client";

import Link from "next/link";
import { use, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ds/button";
import { Card } from "@/components/ds/card";
import { useConfirm } from "@/components/ds/dialog";
import { TextField } from "@/components/ds/field";
import { Slash, TickCircle, Truck, type Icon } from "@/components/ds/icons";
import { InlineAlert } from "@/components/ds/inline-alert";
import { Skeleton } from "@/components/ds/spinner";
import { adminApi, errorMessage } from "@/lib/api";
import { afterRender, apiFailure } from "@/lib/form";
import { carrierName, money, shippingMethodLabel } from "@/lib/format";
import type { AdminOrderDetail, Carrier, VendorOrderStatus } from "@/lib/types";
import { ItemRow } from "../item-row";
import { Row } from "../order-summary";
import { TrackingInfo } from "../tracking-info";
import { AdminHeader, StatusBadge, useVendor, useVendorLinks } from "./admin-shell";
import { AdminPage } from "./common";
import { OrderHistory } from "./order-history";
import { CustomerCard, RelatedPackages } from "./primary-order-view";
import { adminKeys } from "./query-keys";

const actions: Record<VendorOrderStatus, { label: string; icon: Icon; danger?: boolean }> = {
  out_for_delivery: { label: "Mark out for delivery", icon: Truck },
  collected: { label: "Mark cash collected", icon: TickCircle },
  cancelled: { label: "Cancel and restock", icon: Slash, danger: true },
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
  const [ask, question] = useConfirm();

  async function move(status: VendorOrderStatus) {
    const sure =
      status !== "cancelled" ||
      (await ask({
        title: `Cancel order #${order?.number}?`,
        text: "Its items go back in stock. You can't undo this.",
        action: "Cancel order",
        cancel: "Keep order",
        destructive: true,
        icon: Slash,
      }));
    if (sure) update.mutate(status);
  }

  return (
    <>
      <AdminHeader title={order ? `#${order.number}` : "Order"} crumbs={[{ href: links.orders, label: links.primaryOrder ? "All orders" : "Orders" }]} />
      <AdminPage narrow>
        {failure && <InlineAlert tone="error" live>{failure}</InlineAlert>}
        {!order && !failure && <Skeleton className="h-80" />}
        {order && (
          <div className="grid items-start gap-4 lg:grid-cols-[1fr_320px] lg:grid-rows-[auto_1fr]">
            <Card as="section" className="flex min-w-0 flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-h6">{order.vendor_name}</h2>
                <StatusBadge status={order.status} />
              </div>
              <ul className="flex flex-col gap-4">
                {order.items.map((it) => (
                  <ItemRow
                    key={it.id}
                    image={it.image_url}
                    title={it.title}
                    note={
                      <>
                        {it.color} · Size {it.size} · {it.sku}
                        <span className="block tabular-nums">
                          {it.quantity} × {money(it.unit_price_cents, order.currency)}
                        </span>
                      </>
                    }
                    price={money(it.line_total_cents, order.currency)}
                  />
                ))}
              </ul>
              <dl className="flex flex-col gap-2 border-t border-divider pt-4">
                <Row label="Subtotal" value={money(order.subtotal_cents, order.currency)} />
                {order.discount_cents > 0 && (
                  <Row label={`Discount share${order.coupon_code ? ` (${order.coupon_code})` : ""}`} value={`−${money(order.discount_cents, order.currency)}`} good />
                )}
                <Row
                  label={`Shipping (${shippingMethodLabel(order.shipping_method, order.delivery_area)})`}
                  value={order.shipping_cents === 0 ? "Free" : money(order.shipping_cents, order.currency)}
                  good={order.shipping_cents === 0}
                />
                <div className="mt-1 flex items-baseline justify-between gap-4 border-t border-divider pt-3 font-semibold text-heading">
                  <dt>Collect on delivery</dt>
                  <dd className="text-subtitle-3 tabular-nums">{money(order.total_cents, order.currency)}</dd>
                </div>
                <Row label="Platform commission" value={money(order.commission_cents, order.currency)} />
              </dl>
            </Card>

            <aside className="flex min-w-0 flex-col gap-4 lg:row-span-2">
              <Card as="section" className="flex flex-col gap-3">
                <h2 className="text-h6">Update status</h2>
                {order.next_statuses.length === 0 && <p className="text-muted">This order is final; no further changes.</p>}
                {order.next_statuses.map((s) => {
                  const { label, icon, danger } = actions[s];
                  return (
                    <Button
                      key={s}
                      variant={danger ? "destructive-soft" : "primary"}
                      className="sm:max-lg:self-start"
                      icon={icon}
                      disabled={update.isPending}
                      pending={update.isPending && update.variables === s}
                      onClick={() => move(s)}
                    >
                      {label}
                    </Button>
                  );
                })}
              </Card>
              <TrackingCard order={order} queryKey={key} />
              <CustomerCard order={order}>
                <CustomerOrders order={order} listHref={links.customerOrders(order.phone ?? order.email ?? "")} />
              </CustomerCard>
              {links.primaryOrder && <RelatedPackages number={order.number} current={order.id} href={links.primaryOrder(order.number)} />}
            </aside>
            <OrderHistory order={order} queryKey={key} />
          </div>
        )}
      </AdminPage>
      {question}
    </>
  );
}

/** How this customer's other orders ended: worth a look before sending a cash order. */
function CustomerOrders({ order, listHref }: { order: AdminOrderDetail; listHref: string }) {
  const h = order.customer_history;
  if (h.orders === 0) return <p className="mt-2 text-muted">No other orders from this customer.</p>;
  const cancelled = h.cancelled - h.came_back;
  const parts = [
    h.collected && `${h.collected} collected`,
    h.came_back && `${h.came_back} came back`,
    cancelled && `${cancelled} cancelled`,
    h.open && `${h.open} open`,
  ].filter(Boolean);
  return (
    <div className="mt-2 rounded-lg bg-surface-muted px-3 py-2">
      <p>
        <span className="font-semibold text-heading">
          {h.orders} other {h.orders === 1 ? "order" : "orders"}:
        </span>{" "}
        {parts.join(", ")}
      </p>
      <p className="text-muted">Same account, email or phone.</p>
      <Link href={listHref} className="rounded-xs font-semibold text-link underline-offset-5 hover:underline focus-ring">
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
  const field = useRef<HTMLInputElement>(null);
  const save = useMutation({
    mutationFn: (tracking_number: string) => adminApi.setTracking(order.vendor_id, order.id, { carrier, tracking_number }),
    onSuccess: (o) => {
      qc.setQueryData(queryKey, o);
      setTyped(null);
    },
    onError: (err) => {
      if (apiFailure(err).fields.tracking_number) afterRender(() => field.current?.focus());
    },
    // On a refusal, someone may have moved the order to a final status first.
    onSettled: () => qc.invalidateQueries({ queryKey }),
  });
  const failure = save.error ? apiFailure(save.error) : null;
  const editable = order.next_statuses.length > 0;
  if (!editable && !order.tracking && !failure) return null;

  const value = typed ?? saved;
  return (
    <Card as="section" className="flex flex-col gap-3">
      <h2 className="text-h6">{carrierName[carrier]} tracking</h2>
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
            ref={field}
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
          <Button type="submit" variant="secondary" className="self-start" pending={save.isPending} disabled={value === saved}>
            Save tracking number
          </Button>
        </form>
      )}
      {failure && !failure.fields.tracking_number && <InlineAlert tone="error" live>{failure.message}</InlineAlert>}
      {save.isSuccess && typed === null && <InlineAlert tone="success" live>{saved ? "Saved." : "Tracking number removed."}</InlineAlert>}
      {order.tracking && <TrackingInfo tracking={order.tracking} />}
    </Card>
  );
}
