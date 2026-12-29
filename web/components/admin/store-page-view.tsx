"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { adminApi, errorMessage } from "@/lib/api";
import { isRemote } from "@/lib/format";
import type { AdminVendorDetail, AdminVendorProfileInput, Currency, FullAddress, VendorTheme } from "@/lib/types";
import { vendorSiteUrl } from "@/lib/vendor-sites";
import { AddressFields, emptyAddress } from "../address-fields";
import { FieldNote, SelectField, TextField, apiFailure, centsToInput, parseMoney, type FieldErrors } from "../form";
import { Notice, cls } from "../ui";
import { AdminHeader, useAdmin, useOnUnauthorized, useVendor, useVendorLinks } from "./admin-shell";
import { adminKeys } from "./query-keys";

/** A path or https link the browser can show as a preview. */
const previewable = (s: string) => /^\/[^/]/.test(s) || /^https:\/\/[^/]/.test(s);

/** The vendor's page on the store and the theme of its own shop: description, logo and banner (owners and staff). */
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
            <ThemePicker slug={vendor.slug} value={draft.theme} onChange={set("theme")} error={errors.theme} />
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
        {detail && detail.role === "owner" && <CurrencySettings key={detail.id} detail={detail} onSwitched={setDetail} />}
        {/* A new vendor or currency starts the form over with its own fee, UPS setting and address. */}
        {detail && <ShippingSettings key={`${detail.id}-${detail.currency}`} initial={detail} />}
      </div>
    </>
  );
}

const themes: { id: VendorTheme; name: string; text: string }[] = [
  { id: "classic", name: "Classic", text: "Your banner and logo on top, then a grid of products." },
  { id: "gallery", name: "Gallery", text: "Large photos first. A short first sentence in your About text becomes the headline." },
];

/** Saved with the rest of the page. TINGO's own page for the vendor keeps TINGO's look, so the link goes to the vendor's shop. */
function ThemePicker({ slug, value, onChange, error }: { slug: string; value: VendorTheme; onChange: (theme: VendorTheme) => void; error?: string }) {
  const shop = vendorSiteUrl(slug);
  return (
    <fieldset aria-describedby={error ? "theme-hint theme-err" : "theme-hint"}>
      <legend className="text-title-lg font-semibold">Theme</legend>
      <p id="theme-hint" className="font-body text-body-sm text-on-surface-variant">
        The look of your own shop,{" "}
        <a href={shop} target="_blank" className="underline font-semibold break-words">
          {new URL(shop).host}
        </a>
        . It changes when you save the page. Your page on TINGO stays the same.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {themes.map((t) => (
          <label
            key={t.id}
            className={`flex flex-col gap-3 rounded-lg border-2 p-3 cursor-pointer ${value === t.id ? "border-primary bg-surface-container-low" : "border-outline-variant"}`}
          >
            <ThemePicture theme={t.id} />
            <span className="flex gap-3">
              <input
                type="radio"
                name="theme"
                value={t.id}
                checked={value === t.id}
                onChange={() => onChange(t.id)}
                aria-labelledby={`theme-${t.id}-name`}
                aria-describedby={`theme-${t.id}-text`}
                className="mt-0.5 size-5 accent-primary shrink-0"
              />
              <span>
                <span id={`theme-${t.id}-name`} className="block font-headline text-title-md font-semibold">
                  {t.name}
                </span>
                <span id={`theme-${t.id}-text`} className="block font-body text-body-sm text-on-surface-variant">
                  {t.text}
                </span>
              </span>
            </span>
          </label>
        ))}
      </div>
      <FieldNote id="theme" error={error} />
    </fieldset>
  );
}

/** A small drawing of the shop's home page, in the theme's own colours and corners (data-theme, globals.css). */
function ThemePicture({ theme }: { theme: VendorTheme }) {
  const photo = "bg-surface-container-high rounded-lg";
  return (
    <span data-theme={theme} aria-hidden="true" className="flex flex-col gap-2 h-36 overflow-hidden border border-outline-variant bg-surface p-3">
      {theme === "gallery" ? (
        <>
          <span className="grid grid-cols-3 h-16 shrink-0">
            <span className="bg-surface-container-high" />
            <span className="bg-outline-variant" />
            <span className="bg-surface-container-high" />
          </span>
          <span className="flex items-end justify-between">
            <span className="flex flex-col gap-1.5">
              <span className="h-1.5 w-28 bg-on-surface" />
              <span className="h-1.5 w-20 bg-on-surface" />
            </span>
            <span className="h-4 w-12 rounded-button bg-primary" />
          </span>
          <span className="grid grid-cols-2 gap-2 flex-1">
            <span className={photo} />
            <span className={photo} />
          </span>
        </>
      ) : (
        <>
          <span className="relative h-12 shrink-0 rounded-lg bg-gradient-to-br from-primary to-secondary">
            <span className="absolute left-2 bottom-2 size-5 rounded bg-surface-container-lowest" />
          </span>
          <span className="grid grid-cols-3 gap-2 flex-1">
            {[0, 1, 2].map((i) => (
              <span key={i} className="flex flex-col gap-1.5 rounded-lg border border-outline-variant bg-surface-container-lowest p-1.5">
                <span className="flex-1 rounded bg-surface-container-high" />
                <span className="h-1 w-3/4 bg-on-surface-variant" />
                <span className="h-1 w-1/2 bg-primary" />
              </span>
            ))}
          </span>
        </>
      )}
    </span>
  );
}

const currencyNames: Record<Currency, string> = { USD: "US dollar ($)", NPR: "Nepalese rupee (Rs)" };

/** What the vendor sells in. Picking another one first shows what the switch does; nothing changes until it is confirmed. */
function CurrencySettings({ detail, onSwitched }: { detail: AdminVendorDetail; onSwitched: (v: AdminVendorDetail) => void }) {
  const { refresh } = useAdmin();
  const links = useVendorLinks();
  const onUnauthorized = useOnUnauthorized();
  const qc = useQueryClient();
  const [picked, setPicked] = useState(detail.currency);
  const [hidden, setHidden] = useState<number | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function switchCurrency() {
    setBusy(true);
    setFailure(null);
    try {
      const v = await adminApi.updateCurrency(detail.id, picked);
      setHidden(v.hidden_products);
      onSwitched(v);
      void qc.invalidateQueries({ queryKey: adminKeys.all });
      // The switch is done either way, and the product form reads the vendor again.
      refresh().catch(onUnauthorized);
    } catch (err) {
      if (!onUnauthorized(err)) setFailure(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={`${cls.card} p-5 md:p-6 flex flex-col gap-5`} aria-labelledby="currency-h">
      <div>
        <h2 id="currency-h" className="text-title-lg font-semibold">
          Currency
        </h2>
        <p className="font-body text-body-sm text-on-surface-variant">Your prices, delivery fee and new orders are in this currency. Past orders keep theirs.</p>
      </div>
      <SelectField
        id="currency"
        label="You sell in"
        value={picked}
        onChange={(v) => {
          setPicked(v as Currency);
          setHidden(null);
          setFailure(null);
        }}
        className="max-w-xs"
      >
        {Object.entries(currencyNames).map(([code, name]) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </SelectField>
      {picked !== detail.currency && (
        <Notice tone="info">
          {detail.currency === "USD"
            ? "Switching hides your active products until you enter new prices, sets your delivery fee to 0 and turns off UPS, which needs prices in dollars."
            : "Switching hides your active products until you enter new prices, and sets your delivery fee to 0."}
          <span className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={cls.btnPrimary.replace("h-12", "h-10")} onClick={switchCurrency} disabled={busy}>
              {busy ? "Switching…" : `Switch to ${currencyNames[picked]}`}
            </button>
            <button type="button" className={cls.btnSecondary} onClick={() => setPicked(detail.currency)} disabled={busy}>
              Cancel
            </button>
          </span>
        </Notice>
      )}
      {failure && <Notice>{failure}</Notice>}
      {hidden !== null && (
        <Notice tone="info">
          You now sell in {currencyNames[detail.currency]}.{" "}
          {hidden > 0 && (
            <>
              {hidden === 1 ? "1 product is" : `${hidden} products are`} hidden until you enter a new price and set the status to active.{" "}
              <Link href={links.products} className="underline font-semibold">
                Go to products
              </Link>
            </>
          )}
        </Notice>
      )}
    </section>
  );
}

/** Delivery fee (rupee vendors can set a second one for outside the valley), UPS on/off and the ship-from address for UPS rates (USD vendors only). */
function ShippingSettings({ initial }: { initial: AdminVendorDetail }) {
  const vendor = useVendor();
  const onUnauthorized = useOnUnauthorized();
  const [fee, setFee] = useState(centsToInput(initial.cod_fee_cents));
  const [areas, setAreas] = useState(initial.outside_valley_fee_cents !== null);
  const [outsideFee, setOutsideFee] = useState(centsToInput(initial.outside_valley_fee_cents));
  const [ups, setUps] = useState(initial.shipping_carrier === "ups");
  const [shipFrom, setShipFrom] = useState<FullAddress>(initial.ship_from ?? emptyAddress());
  const [errors, setErrors] = useState<FieldErrors>({});
  const [note, setNote] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const usd = initial.currency === "USD";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const cents = parseMoney(fee.trim() || "0");
    const outsideCents = areas ? parseMoney(outsideFee) : null;
    const invalid: FieldErrors = {};
    if (Number.isNaN(cents)) invalid.cod_fee_cents = "Enter an amount like 3 or 3.50.";
    if (Number.isNaN(outsideCents)) {
      invalid.outside_valley_fee_cents = outsideFee.trim() ? "Enter an amount like 3 or 3.50." : "Enter the fee outside the valley.";
    }
    if (Object.keys(invalid).length) {
      setErrors(invalid);
      setNote(null);
      return;
    }
    const hasAddress = shipFrom.line1.trim() !== "" || shipFrom.city.trim() !== "";
    setBusy(true);
    setNote(null);
    try {
      const v = await adminApi.updateShipping(vendor.id, {
        cod_fee_cents: cents,
        outside_valley_fee_cents: outsideCents,
        shipping_carrier: ups ? "ups" : "",
        ship_from: hasAddress ? shipFrom : null,
        currency: initial.currency,
      });
      setFee(centsToInput(v.cod_fee_cents));
      setAreas(v.outside_valley_fee_cents !== null);
      setOutsideFee(centsToInput(v.outside_valley_fee_cents));
      setUps(v.shipping_carrier === "ups");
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
          {usd ? "Customers choose cash on delivery or UPS at checkout." : "Your orders go out cash on delivery. UPS is only for shops that sell in US dollars."} With several
          vendors in one order, each vendor&apos;s fee is added.
        </p>
      </div>
      <TextField
        id="cod_fee"
        label={usd ? "Cash-on-delivery fee per order (USD)" : areas ? "Inside the valley (NPR)" : "Delivery fee per order (NPR)"}
        inputMode="decimal"
        value={fee}
        onChange={setFee}
        error={errors.cod_fee_cents}
        hint="0 for free delivery."
        className="max-w-xs"
      />
      {!usd && (
        <label className="flex items-center gap-2 font-body text-body-md">
          <input type="checkbox" className="size-5 accent-primary" checked={areas} onChange={(e) => setAreas(e.target.checked)} />
          Different fee outside Kathmandu Valley
        </label>
      )}
      {areas && (
        <TextField
          id="outside_valley_fee"
          label="Outside the valley (NPR)"
          inputMode="decimal"
          value={outsideFee}
          onChange={setOutsideFee}
          error={errors.outside_valley_fee_cents}
          hint="0 for free delivery."
          className="max-w-xs"
        />
      )}
      {usd && (
        <>
          <div>
            <label className="flex items-center gap-2 font-body text-body-md">
              <input type="checkbox" className="size-5 accent-primary" checked={ups} onChange={(e) => setUps(e.target.checked)} />
              Ship with UPS
            </label>
            {errors.shipping_carrier ? (
              <p className="mt-1 font-body text-body-sm text-error">{errors.shipping_carrier}</p>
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
        </>
      )}
      {note && <Notice tone={note.tone}>{note.text}</Notice>}
      <button type="submit" className={`${cls.btnPrimary} self-start px-6`} disabled={busy}>
        {busy ? "Saving…" : "Save shipping"}
      </button>
    </form>
  );
}
