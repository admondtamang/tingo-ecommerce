"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Banknote, CircleCheck, Contact } from "lucide-react";
import { ApiRequestError, checkoutApi, errorMessage } from "@/lib/api";
import { isRemote, money } from "@/lib/format";
import type { CheckoutRequest } from "@/lib/types";
import { useCart } from "./cart-provider";
import { TotalsList } from "./order-summary";
import { Notice, cls } from "./ui";

type Fields = { contact: string; name: string; line1: string; city: string; postal_code: string };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[\d\s()-]{7,}$/;

function validate(f: Fields): Partial<Record<keyof Fields, string>> {
  const errors: Partial<Record<keyof Fields, string>> = {};
  if (!EMAIL.test(f.contact.trim()) && !PHONE.test(f.contact.trim())) errors.contact = "Enter a valid email or phone number.";
  if (!f.name.trim()) errors.name = "Enter your full name.";
  if (!f.line1.trim()) errors.line1 = "Enter a street address.";
  if (!f.city.trim()) errors.city = "Enter a city.";
  if (!f.postal_code.trim()) errors.postal_code = "Enter a postal code.";
  return errors;
}

export function CheckoutView() {
  const router = useRouter();
  const { cart, reload } = useCart();
  const [fields, setFields] = useState<Fields>({ contact: "", name: "", line1: "", city: "", postal_code: "" });
  const [errors, setErrors] = useState<Partial<Record<keyof Fields, string>>>({});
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
      contact: f.contact || c.email || c.phone || "",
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

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const v = validate(fields);
    setErrors(v);
    if (Object.keys(v).length) return;
    const contact = fields.contact.trim();
    const req: CheckoutRequest = {
      ...(EMAIL.test(contact) ? { email: contact } : { phone: contact }),
      name: fields.name.trim(),
      address: { line1: fields.line1.trim(), city: fields.city.trim(), postal_code: fields.postal_code.trim() },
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
        const server: Partial<Record<keyof Fields, string>> = {};
        for (const [key, msg] of Object.entries(err.fields)) {
          const k = key === "email" || key === "phone" ? "contact" : key;
          if (k in fields) server[k as keyof Fields] = msg;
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
            <h2 className="text-headline-md font-semibold">Contact & shipping</h2>
            <div>
              <label htmlFor="contact" className={cls.label}>
                Email or phone number <span aria-hidden="true">*</span>
              </label>
              <div className="relative">
                <Contact className="absolute left-4 top-1/2 -translate-y-1/2 size-[18px] text-on-surface-variant" aria-hidden="true" />
                <input
                  id="contact"
                  value={fields.contact}
                  onChange={set("contact")}
                  autoComplete="email"
                  placeholder="alex@example.com or +1 555 234 5678"
                  aria-invalid={!!errors.contact}
                  className={`${cls.input} pl-11`}
                />
              </div>
              <p className={`mt-1 font-body text-body-sm ${errors.contact ? "text-error" : "text-on-surface-variant"}`}>
                {errors.contact ?? "Required for delivery confirmation and courier updates"}
              </p>
            </div>
            {field("name", "Full name", { autoComplete: "name" })}
            {field("line1", "Street address", { autoComplete: "street-address" })}
            <div className="grid grid-cols-2 gap-4">
              {field("city", "City", { autoComplete: "address-level2" })}
              {field("postal_code", "Postal code", { autoComplete: "postal-code", inputMode: "numeric" })}
            </div>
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
