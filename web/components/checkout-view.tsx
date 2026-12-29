"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ApiRequestError, cartApi, checkoutApi, errorMessage } from "@/lib/api";
import { focusInvalid, type FieldErrors } from "@/lib/form";
import { money, needsDeliveryArea } from "@/lib/format";
import type { BillingAddress, Cart, CartCustomer, DeliveryArea, FullAddress, ShippingOption, ShippingReason } from "@/lib/types";
import { useAccount } from "./account-provider";
import { AddressFields, emptyAddress } from "./address-fields";
import { useCart } from "./cart-provider";
import { Button } from "./ds/button";
import { Card } from "./ds/card";
import { Checkbox, RadioGroup } from "./ds/choice";
import { TextField } from "./ds/field";
import { Money, Sms, Truck } from "./ds/icons";
import { InlineAlert } from "./ds/inline-alert";
import { PhoneNumberField } from "./ds/phone-number-input";
import { Skeleton } from "./ds/spinner";
import { ItemRow } from "./item-row";
import { TotalsList } from "./order-summary";

const textLink = "rounded-xs font-semibold text-heading underline underline-offset-4 focus-ring";

type Draft = {
  email: string;
  phone: string;
  name: string;
  address: FullAddress;
  billingSame: boolean;
  billing: BillingAddress;
  saveAddress: boolean;
};

const SAVE_DELAY = 600;

const REASONS: Record<ShippingReason, string> = {
  cod_unavailable: "Some items in your cart can't be sent cash on delivery.",
  vendor_cod_only: "A seller in your cart only delivers cash on delivery.",
  no_ship_from: "A seller in your cart hasn't set up UPS yet.",
  address_needed: "Enter your shipping address to see the UPS price.",
  ups_error: "UPS prices are unavailable right now. Try again in a minute.",
};

const AREAS: Record<DeliveryArea, { title: string; info: string }> = {
  inside_valley: { title: "Inside Kathmandu Valley", info: "Kathmandu, Lalitpur and Bhaktapur. Cash on delivery." },
  outside_valley: { title: "Outside Kathmandu Valley", info: "Anywhere else. Cash on delivery." },
};

function fromCart({ customer: c, totals }: Cart): Draft {
  const blank = emptyAddress(totals.currency === "NPR" ? "NP" : "US");
  return {
    email: c.email ?? "",
    phone: c.phone ?? "",
    name: c.name ?? "",
    address: c.address ?? blank,
    billingSame: !c.billing,
    billing: c.billing ?? { name: "", ...blank },
    saveAddress: c.save_address ?? false,
  };
}

function toCart(d: Draft): CartCustomer {
  return {
    email: d.email,
    phone: d.phone,
    name: d.name,
    address: d.address,
    billing: d.billingSame ? null : d.billing,
    save_address: d.saveAddress,
  };
}

/** Splits API field keys ("address.city", "billing.name") into the form's groups. */
function splitErrors(fields: FieldErrors) {
  const top: FieldErrors = {};
  const address: FieldErrors = {};
  const billing: FieldErrors = {};
  for (const [k, msg] of Object.entries(fields)) {
    if (k.startsWith("address.")) address[k.slice(8)] = msg;
    else if (k.startsWith("billing.")) billing[k.slice(8)] = msg;
    else top[k] = msg;
  }
  return { top, address, billing };
}

export function CheckoutView() {
  const router = useRouter();
  const { cart, run, reload } = useCart();
  const { account } = useAccount();
  // null until the first edit: until then the form shows what the cart holds (it survives reloads).
  const [edited, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  // Kept apart from errors, which every address save replaces: this one stays until an area is picked.
  const [areaError, setAreaError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const draft = edited ?? (cart ? fromCart(cart) : null);

  // Every change is saved to the cart, so the delivery prices follow the address.
  const save = useCallback(
    (d: Draft) =>
      run(async () => {
        try {
          const next = await cartApi.updateCustomer(toCart(d));
          setErrors({});
          return next;
        } catch (err) {
          if (err instanceof ApiRequestError && err.fields) setErrors(err.fields);
          throw err;
        }
      }),
    [run],
  );
  const update = (patch: Partial<Draft>) => {
    if (!draft) return;
    const next = { ...draft, ...patch };
    setDraft(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      void save(next);
    }, SAVE_DELAY);
  };
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  if (!cart || !draft) return <Skeleton className="h-96" />;
  if (cart.items.length === 0) {
    return (
      <InlineAlert>
        Your cart is empty. <Link href="/" className={textLink}>Continue shopping</Link>
      </InlineAlert>
    );
  }

  const { total: shownTotal, currency: shownCurrency } = cart.totals;
  const mismatch = cart.errors.find((e) => e.code === "currency_mismatch");
  const areaMissing = needsDeliveryArea(cart);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setSubmitting(true);
    setFailure(null);
    // Save what was typed in the last moment before placing the order.
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const saveFailed = await save(draft);
    if (saveFailed) {
      setFailure("Please fix the highlighted fields.");
      setSubmitting(false);
      focusInvalid(formRef.current);
      return;
    }
    try {
      // The total on screen: if the server's differs, it answers 409 total_changed and the shopper sees the new one.
      const order = await checkoutApi.placeOrder({ expected_total: shownTotal, expected_currency: shownCurrency });
      await reload();
      router.push(`/orders/${order.number}`);
    } catch (err) {
      if (err instanceof ApiRequestError && err.fields) {
        setErrors(err.fields);
        setAreaError(err.fields.delivery_area);
      }
      setFailure(err instanceof ApiRequestError && err.fields ? "Please fix the highlighted fields." : errorMessage(err));
      setSubmitting(false);
      // Stock, coupon, delivery or total may have changed: show the server's current cart.
      await reload();
      focusInvalid(formRef.current);
    }
  }

  const err = splitErrors(errors);

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-6 font-sans text-body-1 text-body">
      <h1 className="font-heading text-h4 text-heading">Checkout</h1>
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_456px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Section title="Contact">
            <div role="group" aria-label="Email or phone number, at least one" className="grid gap-4 sm:grid-cols-2">
              <TextField id="email" label="Email" icon={Sms} type="email" autoComplete="email" inputMode="email" placeholder="alex@example.com" value={draft.email} onChange={(v) => update({ email: v })} error={err.top.email ?? err.top.contact} />
              <PhoneNumberField id="phone" label="Phone number" defaultCountry={shownCurrency === "NPR" ? "NP" : "US"} value={draft.phone} onChange={(v) => update({ phone: v })} error={err.top.phone} />
            </div>
            <p className="-mt-2 text-muted">Enter at least one. We use it for delivery confirmation and courier updates.</p>
          </Section>

          <Section title="Shipping address">
            <TextField id="name" label="Full name" autoComplete="shipping name" value={draft.name} onChange={(v) => update({ name: v })} error={err.top.name} />
            <AddressFields idPrefix="address" value={draft.address} onChange={(a) => update({ address: a })} errors={err.address} />
            {account && <Checkbox id="save-address" label="Save to my addresses" checked={draft.saveAddress} onChange={(c) => update({ saveAddress: c })} />}
          </Section>

          <Section title="Billing details">
            <Checkbox id="billing-same" label="Same as shipping address" checked={draft.billingSame} onChange={(c) => update({ billingSame: c })} />
            {!draft.billingSame && (
              <>
                <TextField id="billing-name" label="Billing name" autoComplete="billing name" value={draft.billing.name} onChange={(v) => update({ billing: { ...draft.billing, name: v } })} error={err.billing.name} />
                <AddressFields idPrefix="billing" value={draft.billing} onChange={(a) => update({ billing: { ...a, name: draft.billing.name } })} errors={err.billing} />
              </>
            )}
          </Section>

          <DeliverySection
            cart={cart}
            error={areaMissing ? areaError : undefined}
            onChoose={async (o) => setFailure(await run(() => cartApi.setShipping(o.method, o.area)))}
          />

          <Section title="Payment">
            <div className="flex gap-3 rounded-lg bg-surface-muted p-4">
              <Money className="size-6 shrink-0 text-primary-hover" aria-hidden="true" />
              <p className="text-muted">
                <span className="block font-semibold text-heading">Cash on delivery</span>
                Pay in cash when your package arrives, whichever way it is delivered.
              </p>
            </div>
          </Section>
        </div>

        <Card as="aside" className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-24">
          <h2 className="font-heading text-h6 text-heading">Order summary</h2>
          <ul className="flex flex-col gap-4">
            {cart.items.map((i) => (
              <ItemRow key={i.id} image={i.image_url} title={i.title} note={`${i.color} · Size ${i.size} · Qty ${i.quantity}`} price={money(i.line_total, i.currency)} />
            ))}
          </ul>
          <div className="border-t border-divider pt-4">
            <TotalsList totals={cart.totals} couponCode={cart.coupon?.code} totalLabel="Due on delivery" areaMissing={areaMissing} />
          </div>
          {mismatch ? (
            <InlineAlert tone="error" live>
              {mismatch.message} <Link href="/cart" className={textLink}>Go to cart</Link>
            </InlineAlert>
          ) : (
            failure && <InlineAlert tone="error" live>{failure}</InlineAlert>
          )}
          <Button type="submit" size="lg" pending={submitting} disabled={!!mismatch}>
            {areaMissing ? "Place order" : `Place order · ${money(shownTotal, shownCurrency)}`}
          </Button>
        </Card>
      </div>
    </form>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card as="section" className="flex flex-col gap-4">
      <h2 className="font-heading text-h6 text-heading">{title}</h2>
      {children}
    </Card>
  );
}

/** The delivery options the cart offers, with each one's price; picking one saves it on the cart. */
function DeliverySection({ cart, error, onChoose }: { cart: Cart; error?: string; onChoose: (o: ShippingOption) => Promise<void> }) {
  const [picking, setPicking] = useState<string | null>(null); // shown as picked while the server recalculates
  const changed = cart.errors.find((e) => e.code === "shipping_method_changed");
  const vendorName = (id: string) => cart.vendors.find((v) => v.vendor.id === id)?.vendor.name ?? "Seller";
  const label = (o: ShippingOption) => (o.area ? AREAS[o.area].title : o.method === "ups" ? (o.service ?? "UPS") : "Cash on delivery");
  const price = (o: ShippingOption) => (o.total === 0 ? "Free" : money(o.total, cart.totals.currency));
  // "cod" is listed once per area.
  const idOf = (o: ShippingOption) => o.area ?? o.method;
  const chosen = cart.shipping.options.find((o) => o.available && o.method === cart.shipping.method && (!o.area || o.area === cart.shipping.area));
  const pick = async (id: string) => {
    const option = cart.shipping.options.find((o) => idOf(o) === id);
    if (!option) return;
    setPicking(id);
    await onChoose(option);
    setPicking((p) => (p === id ? null : p)); // a later pick stays
  };
  const info = (o: ShippingOption) => {
    if (!o.available && o.reason) return REASONS[o.reason];
    if (o.area) return AREAS[o.area].info;
    return o.method === "cod" ? "Local courier, delivered in 2–4 business days." : "Tracked delivery with UPS.";
  };
  return (
    <Section title="Delivery">
      {changed && <InlineAlert live>{changed.message}</InlineAlert>}
      <RadioGroup
        id="delivery"
        label="Delivery"
        hideLabel
        cards
        value={picking ?? (chosen ? idOf(chosen) : "")}
        onChange={pick}
        error={error}
        options={cart.shipping.options.map((o) => {
          const Icon = o.method === "ups" ? Truck : Money;
          return {
            value: idOf(o),
            disabled: !o.available,
            label: (
              <span className="flex items-center gap-2">
                <Icon className="size-5 shrink-0 text-primary-hover" aria-hidden="true" />
                {label(o)}
              </span>
            ),
            hint: (
              <>
                {info(o)}
                {o.available && cart.vendors.length > 1 && (
                  <span className="mt-2 block">
                    {o.vendors.map((v) => (
                      <span key={v.vendor_id} className="flex justify-between gap-3">
                        <span className="truncate">{vendorName(v.vendor_id)}</span>
                        <span className="tabular-nums">{v.cents === 0 ? "Free" : money(v.cents, cart.totals.currency)}</span>
                      </span>
                    ))}
                  </span>
                )}
              </>
            ),
            end: o.available && <span className="font-semibold text-heading tabular-nums">{price(o)}</span>,
          };
        })}
      />
      {cart.shipping.options
        .filter((o) => o.method === cart.shipping.method && o.warnings?.length)
        .map((o) => (
          <InlineAlert key={o.method}>
            Some products have no size or weight, so standard rates were used: {o.warnings!.map((w) => w.title).join(", ")}.
          </InlineAlert>
        ))}
    </Section>
  );
}
