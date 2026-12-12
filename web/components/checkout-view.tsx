"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Banknote, CircleCheck, Mail, Phone } from "lucide-react";
import { ApiRequestError, checkoutApi, errorMessage } from "@/lib/api";
import { isRemote, money } from "@/lib/format";
import type { CheckoutRequest } from "@/lib/types";
import { useCart } from "./cart-provider";
import { TotalsList } from "./order-summary";
import { Notice, cls } from "./ui";

type Fields = {
  email: string;
  phone: string;
  name: string;
  line1: string;
  city: string;
  postal_code: string;
  billing_name: string;
  billing_line1: string;
  billing_city: string;
  billing_postal_code: string;
};
/** Field errors use the API's keys; "contact" means both email and phone are empty. */
type Errors = Partial<Record<keyof Fields | "contact", string>>;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[\d\s()-]{7,}$/;
const blank: Fields = {
  email: "",
  phone: "",
  name: "",
  line1: "",
  city: "",
  postal_code: "",
  billing_name: "",
  billing_line1: "",
  billing_city: "",
  billing_postal_code: "",
};

function validate(f: Fields, billingSame: boolean): Errors {
  const errors: Errors = {};
  const email = f.email.trim();
  const phone = f.phone.trim();
  if (!email && !phone) errors.contact = "Enter an email address or a phone number.";
  if (email && !EMAIL.test(email)) errors.email = "Enter a valid email address.";
  if (phone && !PHONE.test(phone)) errors.phone = "Enter a valid phone number.";
  if (!f.name.trim()) errors.name = "Enter your full name.";
  if (!f.line1.trim()) errors.line1 = "Enter a street address.";
  if (!f.city.trim()) errors.city = "Enter a city.";
  if (!f.postal_code.trim()) errors.postal_code = "Enter a postal code.";
  if (!billingSame) {
    if (!f.billing_name.trim()) errors.billing_name = "Enter the billing name.";
    if (!f.billing_line1.trim()) errors.billing_line1 = "Enter a billing street address.";
    if (!f.billing_city.trim()) errors.billing_city = "Enter a billing city.";
    if (!f.billing_postal_code.trim()) errors.billing_postal_code = "Enter a billing postal code.";
  }
  return errors;
}

export function CheckoutView() {
  const router = useRouter();
  const { cart, reload } = useCart();
  const [fields, setFields] = useState<Fields>(blank);
  const [billingSame, setBillingSame] = useState(true);
  const [errors, setErrors] = useState<Errors>({});
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  // Prefill once from the cart's saved details (a signed-in account's cart
  // starts with its email and name). Never overwrite what the shopper typed.
  const prefilled = useRef(false);
  useEffect(() => {
    if (!cart || prefilled.current) return;
    prefilled.current = true;
    const c = cart.customer;
    setFields((f) => ({
      ...f,
      email: f.email || c.email || "",
      phone: f.phone || c.phone || "",
      name: f.name || c.name || "",
      line1: f.line1 || c.address?.line1 || "",
      city: f.city || c.address?.city || "",
      postal_code: f.postal_code || c.address?.postal_code || "",
    }));
  }, [cart]);

  if (!cart) return <div className="h-96 rounded-xl bg-surface-container animate-pulse" />;
  if (cart.items.length === 0) {
    return (
      <Notice tone="info">
        Your cart is empty. <Link href="/" className="underline font-semibold">Continue shopping</Link>
      </Notice>
    );
  }

  const set = (k: keyof Fields) => (e: React.ChangeEvent<HTMLInputElement>) => setFields((f) => ({ ...f, [k]: e.target.value }));
  const t = (k: keyof Fields) => fields[k].trim();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const v = validate(fields, billingSame);
    setErrors(v);
    if (Object.keys(v).length) {
      document.getElementById(Object.keys(v)[0] === "contact" ? "email" : Object.keys(v)[0])?.focus();
      return;
    }
    const req: CheckoutRequest = {
      ...(t("email") && { email: t("email") }),
      ...(t("phone") && { phone: t("phone") }),
      name: t("name"),
      address: { line1: t("line1"), city: t("city"), postal_code: t("postal_code") },
      ...(!billingSame && {
        billing: { name: t("billing_name"), line1: t("billing_line1"), city: t("billing_city"), postal_code: t("billing_postal_code") },
      }),
      note: cart?.customer.note,
      payment_method: "cod",
    };
    setSubmitting(true);
    setFailure(null);
    try {
      const order = await checkoutApi.placeOrder(req);
      await reload();
      router.push(`/orders/${order.number}`);
    } catch (err) {
      if (err instanceof ApiRequestError && err.fields) {
        const server: Errors = {};
        for (const [key, msg] of Object.entries(err.fields)) {
          if (key === "contact" || key in fields) server[key as keyof Errors] = msg;
        }
        setErrors(server);
      }
      setFailure(errorMessage(err));
      setSubmitting(false);
      // Stock or coupon may have changed: show the server's current cart.
      await reload();
    }
  }

  const field = (k: keyof Fields, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label htmlFor={k} className={cls.label}>
        {label} <span aria-hidden="true">*</span>
      </label>
      <input
        id={k}
        value={fields[k]}
        onChange={set(k)}
        aria-invalid={!!errors[k]}
        aria-describedby={errors[k] ? `${k}-err` : undefined}
        className={cls.input}
        {...props}
      />
      {errors[k] && (
        <p id={`${k}-err`} className="mt-1 font-body text-body-sm text-error">
          {errors[k]}
        </p>
      )}
    </div>
  );

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      <h1 className="text-headline-lg font-bold">Checkout</h1>
      <div className="grid gap-6 lg:grid-cols-[1fr_456px] items-start">
        <div className="min-w-0 flex flex-col gap-6">
          <section className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`}>
            <h2 className="text-headline-md font-semibold">Contact</h2>
            <fieldset className="flex flex-col gap-2" aria-describedby="contact-hint">
              <legend className="sr-only">Email or phone number, at least one</legend>
              <div className="grid gap-4 sm:grid-cols-2">
                <ContactInput id="email" label="Email" icon={Mail} type="email" autoComplete="email" inputMode="email" placeholder="alex@example.com" value={fields.email} onChange={set("email")} error={errors.email} missing={!!errors.contact} />
                <ContactInput id="phone" label="Phone number" icon={Phone} type="tel" autoComplete="tel" inputMode="tel" placeholder="+1 555 234 5678" value={fields.phone} onChange={set("phone")} error={errors.phone} missing={!!errors.contact} />
              </div>
              <p id="contact-hint" className={`font-body text-body-sm ${errors.contact ? "text-error" : "text-on-surface-variant"}`}>
                {errors.contact ?? "Enter at least one. We use it for delivery confirmation and courier updates."}
              </p>
            </fieldset>
          </section>

          <section className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`}>
            <h2 className="text-headline-md font-semibold">Shipping address</h2>
            {field("name", "Full name", { autoComplete: "shipping name" })}
            {field("line1", "Street address", { autoComplete: "shipping street-address" })}
            <div className="grid grid-cols-2 gap-4">
              {field("city", "City", { autoComplete: "shipping address-level2" })}
              {field("postal_code", "Postal code", { autoComplete: "shipping postal-code", inputMode: "numeric" })}
            </div>
          </section>

          <section className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`}>
            <h2 className="text-headline-md font-semibold">Billing details</h2>
            <label htmlFor="billing-same" className="flex items-center gap-3 font-body text-body-md cursor-pointer">
              <input
                id="billing-same"
                type="checkbox"
                checked={billingSame}
                onChange={(e) => {
                  setBillingSame(e.target.checked);
                  setErrors((errs) => Object.fromEntries(Object.entries(errs).filter(([k]) => !k.startsWith("billing_"))));
                }}
                className="size-5 accent-primary"
              />
              Same as shipping address
            </label>
            {!billingSame && (
              <>
                {field("billing_name", "Billing name", { autoComplete: "billing name" })}
                {field("billing_line1", "Street address", { autoComplete: "billing street-address" })}
                <div className="grid grid-cols-2 gap-4">
                  {field("billing_city", "City", { autoComplete: "billing address-level2" })}
                  {field("billing_postal_code", "Postal code", { autoComplete: "billing postal-code", inputMode: "numeric" })}
                </div>
              </>
            )}
          </section>

          <section className={`${cls.card} p-5 md:p-6 flex flex-col gap-4`}>
            <div className="flex items-center justify-between">
              <h2 className="text-headline-md font-semibold">Payment method</h2>
              <span className="rounded-full bg-success-container px-2.5 py-0.5 font-body text-label-md font-semibold text-on-success-container">
                Recommended
              </span>
            </div>
            <label className="flex gap-3 rounded-lg border-2 border-primary bg-surface-container-low p-4 cursor-pointer">
              <input type="radio" name="payment" value="cod" defaultChecked className="sr-only" />
              <Banknote className="size-6 text-primary shrink-0" aria-hidden="true" />
              <span className="flex-1">
                <span className="block font-headline text-title-md font-semibold">Cash on Delivery</span>
                <span className="block font-body text-body-md text-on-surface-variant">
                  Pay in cash directly to the courier when your package arrives. No upfront payment required.
                </span>
              </span>
              <CircleCheck className="size-5 text-primary shrink-0" aria-hidden="true" />
            </label>
            <p className="font-body text-body-sm text-on-surface-variant">Online card payments are not yet enabled for this store.</p>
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
                <span className={cls.price}>{money(i.line_total)}</span>
              </li>
            ))}
          </ul>
          <div className="border-t border-outline-variant pt-4">
            <TotalsList totals={cart.totals} couponCode={cart.coupon?.code} totalLabel="Due on delivery" />
          </div>
          {failure && <Notice>{failure}</Notice>}
          <button type="submit" className={cls.btnPrimary} disabled={submitting}>
            {submitting ? "Placing order…" : "Confirm Cash on Delivery order"}
          </button>
        </aside>
      </div>
    </form>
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
