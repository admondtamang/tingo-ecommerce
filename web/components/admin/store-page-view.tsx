"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { adminApi, errorMessage } from "@/lib/api";
import { isRemote } from "@/lib/format";
import type { AdminVendorDetail, AdminVendorProfileInput, FullAddress } from "@/lib/types";
import { AddressFields, emptyAddress } from "../address-fields";
import { TextField, apiFailure, centsToInput, parseMoney, type FieldErrors } from "../form";
import { Notice, cls } from "../ui";
import { AdminHeader, useOnUnauthorized, useVendor } from "./admin-shell";
import { adminKeys } from "./query-keys";

/** A path or https link the browser can show as a preview. */
const previewable = (s: string) => /^\/[^/]/.test(s) || /^https:\/\/[^/]/.test(s);

/** The vendor's page on the store: description, logo and banner (owners and staff). */
export function StorePageView() {
  const vendor = useVendor();
  const onUnauthorized = useOnUnauthorized();
  const qc = useQueryClient();
  const [draft, setDraft] = useState<AdminVendorProfileInput | null>(null);
  const [detail, setDetail] = useState<AdminVendorDetail | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    adminApi
      .vendor(vendor.id)
      .then((v) => {
        if (!alive) return;
        setDetail(v);
        setDraft({ location: v.location, description: v.description, logo_url: v.logo_url, banner_url: v.banner_url, theme: v.theme, photos: v.photos });
      })
      .catch((err) => alive && !onUnauthorized(err) && setFailure(errorMessage(err)));
    return () => {
      alive = false;
    };
  }, [vendor.id, onUnauthorized]);

  const set = (k: keyof AdminVendorProfileInput) => (v: string) => {
    setDraft((d) => (d ? { ...d, [k]: v } : d));
    setSaved(false);
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setBusy(true);
    setFailure(null);
    try {
      const v = await adminApi.updateProfile(vendor.id, draft);
      setDraft({ location: v.location, description: v.description, logo_url: v.logo_url, banner_url: v.banner_url, theme: v.theme, photos: v.photos });
      setErrors({});
      setSaved(true);
      // The vendor's location shows in the platform vendor list.
      void qc.invalidateQueries({ queryKey: adminKeys.all });
    } catch (err) {
      if (onUnauthorized(err)) return;
      const { fields, message } = apiFailure(err);
      setErrors(fields);
      setFailure(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <AdminHeader title="Store page">
        <Link href={`/vendors/${vendor.slug}`} target="_blank" className={cls.btnSecondary}>
          <ExternalLink className="size-[18px]" aria-hidden="true" />
          View page
        </Link>
      </AdminHeader>
      <div className="p-4 md:p-8 flex flex-col gap-6 max-w-[960px]">
        {!vendor.active && <Notice tone="info">This vendor is inactive, so its page is hidden from the store.</Notice>}
        {failure && <Notice>{failure}</Notice>}
        {saved && <Notice tone="info">Saved. The store shows the new page now.</Notice>}
        {!draft ? (
          !failure && <div className="h-96 rounded-xl bg-surface-container animate-pulse" />
        ) : (
          <form onSubmit={submit} noValidate className={`${cls.card} p-5 md:p-6 flex flex-col gap-5`}>
            <div className="relative h-32 md:h-44 rounded-lg overflow-hidden bg-gradient-to-br from-primary to-secondary" aria-label="Banner preview">
              {previewable(draft.banner_url) && (
                <Image src={draft.banner_url} unoptimized={isRemote(draft.banner_url)} alt="" fill sizes="900px" className="object-cover" />
              )}
              {previewable(draft.logo_url) && (
                <span className="absolute left-4 bottom-4 size-16 rounded-xl overflow-hidden border-2 border-surface-container-lowest bg-surface-container-lowest">
                  <Image src={draft.logo_url} unoptimized={isRemote(draft.logo_url)} alt="" fill sizes="64px" className="object-cover" />
                </span>
              )}
            </div>
            <div>
              <label htmlFor="description" className={cls.label}>
                About <span className="font-normal text-on-surface-variant">(optional)</span>
              </label>
              <textarea
                id="description"
                value={draft.description}
                onChange={(e) => set("description")(e.target.value)}
                rows={4}
                maxLength={1000}
                aria-invalid={!!errors.description}
                className={`${cls.input} h-auto py-3`}
              />
              {errors.description ? (
                <p className="mt-1 font-body text-body-sm text-error">{errors.description}</p>
              ) : (
                <p className="mt-1 font-body text-body-sm text-on-surface-variant">A few sentences shown under your name on the store.</p>
              )}
            </div>
            <TextField id="location" label="Location" optional value={draft.location} onChange={set("location")} error={errors.location} maxLength={100} />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                id="logo"
                label="Logo"
                optional
                value={draft.logo_url}
                onChange={set("logo_url")}
                error={errors.logo_url}
                hint="Square image: /path.png or https:// link."
                maxLength={500}
              />
              <TextField
                id="banner"
                label="Banner"
                optional
                value={draft.banner_url}
                onChange={set("banner_url")}
                error={errors.banner_url}
                hint="Wide image: /path.jpg or https:// link."
                maxLength={500}
              />
            </div>
            <button type="submit" className={`${cls.btnPrimary} self-start px-6`} disabled={busy}>
              {busy ? "Saving…" : "Save page"}
            </button>
          </form>
        )}
        {detail && <ShippingSettings initial={detail} />}
      </div>
    </>
  );
}

/** Cash-on-delivery fee, UPS on/off and the ship-from address UPS rates are calculated from. */
function ShippingSettings({ initial }: { initial: AdminVendorDetail }) {
  const vendor = useVendor();
  const onUnauthorized = useOnUnauthorized();
  const [fee, setFee] = useState(centsToInput(initial.cod_fee_cents));
  const [ups, setUps] = useState(initial.ups_enabled);
  const [shipFrom, setShipFrom] = useState<FullAddress>(initial.ship_from ?? emptyAddress());
  const [errors, setErrors] = useState<FieldErrors>({});
  const [note, setNote] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const cents = parseMoney(fee.trim() || "0");
    if (Number.isNaN(cents)) {
      setErrors({ cod_fee_cents: "Enter an amount like 3 or 3.50." });
      return;
    }
    const hasAddress = shipFrom.line1.trim() !== "" || shipFrom.city.trim() !== "";
    setBusy(true);
    setNote(null);
    try {
      const v = await adminApi.updateShipping(vendor.id, { cod_fee_cents: cents, ups_enabled: ups, ship_from: hasAddress ? shipFrom : null });
      setFee(centsToInput(v.cod_fee_cents));
      setUps(v.ups_enabled);
      setShipFrom(v.ship_from ?? emptyAddress());
      setErrors({});
      setNote({ tone: "info", text: "Shipping settings saved." });
    } catch (err) {
      if (onUnauthorized(err)) return;
      const { fields, message } = apiFailure(err);
      setErrors(fields);
      setNote({ tone: "error", text: message });
    } finally {
      setBusy(false);
    }
  }

  // Address errors come back as ship_from.<field>; AddressFields wants bare field names.
  const addressErrors = Object.fromEntries(
    Object.entries(errors).filter(([k]) => k.startsWith("ship_from.")).map(([k, v]) => [k.slice("ship_from.".length), v]),
  );

  return (
    <form onSubmit={submit} noValidate className={`${cls.card} p-5 md:p-6 flex flex-col gap-5`} aria-labelledby="shipping-h">
      <div>
        <h2 id="shipping-h" className="text-title-lg font-semibold">
          Shipping
        </h2>
        <p className="font-body text-body-sm text-on-surface-variant">
          Customers choose cash on delivery or UPS at checkout. With several vendors in one order, each vendor&apos;s fee is added.
        </p>
      </div>
      <TextField
        id="cod_fee"
        label="Cash-on-delivery fee per order (USD)"
        inputMode="decimal"
        value={fee}
        onChange={setFee}
        error={errors.cod_fee_cents}
        hint="0 for free delivery."
        className="max-w-xs"
      />
      <div>
        <label className="flex items-center gap-2 font-body text-body-md">
          <input type="checkbox" className="size-5 accent-primary" checked={ups} onChange={(e) => setUps(e.target.checked)} />
          Ship with UPS
        </label>
        {errors.ups_enabled ? (
          <p className="mt-1 font-body text-body-sm text-error">{errors.ups_enabled}</p>
        ) : (
          <p className="mt-1 font-body text-body-sm text-on-surface-variant">
            Off means cash on delivery only, and UPS is not offered for carts with your products.
          </p>
        )}
      </div>
      <fieldset className="flex flex-col gap-3">
        <legend className="text-title-md font-semibold mb-1">Ship-from address</legend>
        <p className="font-body text-body-sm text-on-surface-variant">Where UPS picks up. Needed for UPS rates.</p>
        <AddressFields idPrefix="ship_from" value={shipFrom} onChange={setShipFrom} errors={addressErrors} />
      </fieldset>
      {note && <Notice tone={note.tone}>{note.text}</Notice>}
      <button type="submit" className={`${cls.btnPrimary} self-start px-6`} disabled={busy}>
        {busy ? "Saving…" : "Save shipping"}
      </button>
    </form>
  );
}
