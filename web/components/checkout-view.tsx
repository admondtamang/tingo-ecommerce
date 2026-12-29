"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Banknote, Mail, Phone, Truck } from "lucide-react";
import { ApiRequestError, cartApi, checkoutApi, errorMessage } from "@/lib/api";
import { isRemote, money, needsDeliveryArea } from "@/lib/format";
import type { BillingAddress, Cart, CartCustomer, DeliveryArea, FullAddress, ShippingOption, ShippingReason } from "@/lib/types";
import { useAccount } from "./account-provider";
import { AddressFields, emptyAddress } from "./address-fields";
import { useCart } from "./cart-provider";
import type { FieldErrors } from "./form";
import { FieldNote, TextField } from "./form";
import { TotalsList } from "./order-summary";
import { Notice, cls } from "./ui";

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

  if (!cart || !draft) return <div className="h-96 rounded-xl bg-surface-container animate-pulse" />;
  if (cart.items.length === 0) {
    return (
      <Notice tone="info">
        Your cart is empty. <Link href="/" className="underline font-semibold">Continue shopping</Link>
      </Notice>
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
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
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
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
    }
  }

  const err = splitErrors(errors);
  const missingContact = !!err.top.contact;

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-6">
      <h1 className="text-headline-lg font-bold">Checkout</h1>
      <div className="grid gap-6 lg:grid-cols-[1fr_456px] items-start">
        <div className="min-w-0 flex flex-col gap-6">
          <section className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`}>
            <h2 className="text-headline-md font-semibold">Contact</h2>
            <fieldset className="flex flex-col gap-2" aria-describedby="contact-hint">
              <legend className="sr-only">Email or phone number, at least one</legend>
              <div className="grid gap-4 sm:grid-cols-2">
                <ContactInput id="email" label="Email" icon={Mail} type="email" autoComplete="email" inputMode="email" placeholder="alex@example.com" value={draft.email} onChange={(e) => update({ email: e.target.value })} error={err.top.email} missing={missingContact} />
                <ContactInput id="phone" label="Phone number" icon={Phone} type="tel" autoComplete="tel" inputMode="tel" placeholder="+1 555 234 5678" value={draft.phone} onChange={(e) => update({ phone: e.target.value })} error={err.top.phone} missing={missingContact} />
              </div>
              <p id="contact-hint" className={`font-body text-body-sm ${missingContact ? "text-error" : "text-on-surface-variant"}`}>
                {err.top.contact ?? "Enter at least one. We use it for delivery confirmation and courier updates."}
              </p>
            </fieldset>
          </section>

          <section className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`}>
            <h2 className="text-headline-md font-semibold">Shipping address</h2>
            <TextField id="name" label="Full name" autoComplete="shipping name" value={draft.name} onChange={(v) => update({ name: v })} error={err.top.name} />
            <AddressFields idPrefix="address" value={draft.address} onChange={(a) => update({ address: a })} errors={err.address} />
            {account && (
              <label htmlFor="save-address" className="flex items-center gap-3 font-body text-body-md cursor-pointer">
                <input id="save-address" type="checkbox" checked={draft.saveAddress} onChange={(e) => update({ saveAddress: e.target.checked })} className="size-5 accent-primary" />
                Save to my addresses
              </label>
            )}
          </section>

          <section className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`}>
            <h2 className="text-headline-md font-semibold">Billing details</h2>
            <label htmlFor="billing-same" className="flex items-center gap-3 font-body text-body-md cursor-pointer">
              <input id="billing-same" type="checkbox" checked={draft.billingSame} onChange={(e) => update({ billingSame: e.target.checked })} className="size-5 accent-primary" />
              Same as shipping address
            </label>
            {!draft.billingSame && (
              <>
                <TextField id="billing-name" label="Billing name" autoComplete="billing name" value={draft.billing.name} onChange={(v) => update({ billing: { ...draft.billing, name: v } })} error={err.billing.name} />
                <AddressFields idPrefix="billing" value={draft.billing} onChange={(a) => update({ billing: { ...a, name: draft.billing.name } })} errors={err.billing} />
              </>
            )}
          </section>

          <DeliverySection
            cart={cart}
            error={areaMissing ? areaError : undefined}
            onChoose={async (o) => setFailure(await run(() => cartApi.setShipping(o.method, o.area)))}
          />

          <section className={`${cls.card} p-5 md:p-6 flex flex-col gap-3`}>
            <h2 className="text-headline-md font-semibold">Payment</h2>
            <div className="flex gap-3 rounded-lg border border-outline-variant bg-surface-container-low p-4">
              <Banknote className="size-6 text-primary shrink-0" aria-hidden="true" />
              <p className="font-body text-body-md text-on-surface-variant">
                <span className="block font-headline text-title-md font-semibold text-on-surface">Cash on delivery</span>
                Pay in cash when your package arrives, whichever way it is delivered.
              </p>
            </div>
          </section>
        </div>

        <aside className={`${cls.card} min-w-0 p-6 flex flex-col gap-5 lg:sticky lg:top-24`}>
          <h2 className="text-title-lg font-semibold">Order summary</h2>
          <ul className="flex flex-col gap-4">
            {cart.items.map((i) => (
              <li key={i.id} className="flex items-center gap-4">
                <div className="relative size-16 shrink-0 rounded-lg overflow-hidden bg-surface-container-low">
                  <Image src={i.image_url} unoptimized={isRemote(i.image_url)} alt="" fill sizes="64px" className="object-cover" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-headline text-title-md font-semibold truncate">{i.title}</p>
                  <p className="font-body text-body-sm text-on-surface-variant">
                    {i.color} · Size {i.size} · Qty {i.quantity}
                  </p>
                </div>
                <span className={cls.price}>{money(i.line_total, i.currency)}</span>
              </li>
            ))}
          </ul>
          <div className="border-t border-outline-variant pt-4">
            <TotalsList totals={cart.totals} couponCode={cart.coupon?.code} totalLabel="Due on delivery" areaMissing={areaMissing} />
          </div>
          {mismatch ? (
            <Notice>
              {mismatch.message} <Link href="/cart" className="underline font-semibold">Go to cart</Link>
            </Notice>
          ) : (
            failure && <Notice>{failure}</Notice>
          )}
          <button type="submit" className={cls.btnPrimary} disabled={submitting || !!mismatch}>
            {submitting ? "Placing order…" : areaMissing ? "Place order" : `Place order · ${money(shownTotal, shownCurrency)}`}
          </button>
        </aside>
      </div>
    </form>
  );
}

/** The delivery options the cart offers, with each one's price; picking one saves it on the cart. */
function DeliverySection({ cart, error, onChoose }: { cart: Cart; error?: string; onChoose: (o: ShippingOption) => Promise<void> }) {
  const [picking, setPicking] = useState<string | null>(null); // shown as picked while the server recalculates
  const changed = cart.errors.find((e) => e.code === "shipping_method_changed");
  const vendorName = (id: string) => cart.vendors.find((v) => v.vendor.id === id)?.vendor.name ?? "Seller";
  const label = (o: ShippingOption) => (o.area ? AREAS[o.area].title : o.method === "ups" ? (o.service ?? "UPS") : "Cash on delivery");
  const price = (o: ShippingOption) => (o.total === 0 ? "Free" : money(o.total, cart.totals.currency));
  return (
    <section className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`}>
      <h2 id="delivery-heading" className="text-headline-md font-semibold">Delivery</h2>
      {changed && <Notice tone="info">{changed.message}</Notice>}
      {/* Focusable, so a failed submit can move here like to any other invalid field. */}
      <div
        role="radiogroup"
        tabIndex={-1}
        aria-labelledby="delivery-heading"
        aria-invalid={!!error}
        aria-describedby={error ? "delivery-err" : undefined}
        className="flex flex-col gap-3"
      >
        {cart.shipping.options.map((o) => {
          const id = o.area ?? o.method; // "cod" is listed once per area
          const checked = picking ? id === picking : o.method === cart.shipping.method && (!o.area || o.area === cart.shipping.area) && o.available;
          const pick = async () => {
            setPicking(id);
            await onChoose(o);
            setPicking((p) => (p === id ? null : p)); // a later pick stays
          };
          const Icon = o.method === "ups" ? Truck : Banknote;
          return (
            <label
              key={id}
              className={`flex gap-3 rounded-lg border-2 p-4 ${checked ? "border-primary bg-surface-container-low" : "border-outline-variant"} ${o.available ? "cursor-pointer" : "opacity-70"}`}
            >
              <input type="radio" name="delivery" value={id} checked={checked} disabled={!o.available} onChange={pick} className="mt-1 size-5 accent-primary shrink-0" aria-describedby={`delivery-${id}-info`} />
              <Icon className="size-6 text-primary shrink-0" aria-hidden="true" />
              <span className="flex-1 min-w-0">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="font-headline text-title-md font-semibold">{label(o)}</span>
                  {o.available && <span className="font-mono tabular-nums">{price(o)}</span>}
                </span>
                <span id={`delivery-${id}-info`} className="block font-body text-body-sm text-on-surface-variant">
                  {!o.available && o.reason
                    ? REASONS[o.reason]
                    : o.area
                      ? AREAS[o.area].info
                      : o.method === "cod"
                        ? "Local courier, delivered in 2–4 business days."
                        : "Tracked delivery with UPS."}
                </span>
                {o.available && cart.vendors.length > 1 && (
                  <span className="mt-2 block font-body text-body-sm">
                    {o.vendors.map((v) => (
                      <span key={v.vendor_id} className="flex justify-between gap-3">
                        <span className="text-on-surface-variant truncate">{vendorName(v.vendor_id)}</span>
                        <span className="font-mono tabular-nums">{v.cents === 0 ? "Free" : money(v.cents, cart.totals.currency)}</span>
                      </span>
                    ))}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
      <FieldNote id="delivery" error={error} />
      {cart.shipping.options
        .filter((o) => o.method === cart.shipping.method && o.warnings?.length)
        .map((o) => (
          <Notice key={o.method} tone="info">
            Some products have no size or weight, so standard rates were used: {o.warnings!.map((w) => w.title).join(", ")}.
          </Notice>
        ))}
    </section>
  );
}

/** Email or phone: neither is required alone, but one of them is. */
function ContactInput({
  id,
  label,
  icon: Icon,
  error,
  missing,
  ...props
}: { id: string; label: string; icon: typeof Mail; error?: string; missing: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label htmlFor={id} className={cls.label}>
        {label}
      </label>
      <div className="relative">
        <Icon className="absolute left-4 top-1/2 -translate-y-1/2 size-[18px] text-on-surface-variant" aria-hidden="true" />
        <input
          id={id}
          aria-invalid={!!error || missing}
          aria-describedby={error ? `${id}-err` : "contact-hint"}
          className={`${cls.input} pl-11`}
          {...props}
        />
      </div>
      {error && (
        <p id={`${id}-err`} className="mt-1 font-body text-body-sm text-error">
          {error}
        </p>
      )}
    </div>
  );
}
