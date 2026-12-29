"use client";

import Image from "next/image";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button, ButtonLink } from "@/components/ds/button";
import { Checkbox, RadioGroup } from "@/components/ds/choice";
import { TextArea, TextField } from "@/components/ds/field";
import { FormSection, FormSections } from "@/components/ds/form-section";
import { ExportSquare } from "@/components/ds/icons";
import { InlineAlert } from "@/components/ds/inline-alert";
import { SelectField } from "@/components/ds/select";
import { Skeleton } from "@/components/ds/spinner";
import { adminApi, errorMessage } from "@/lib/api";
import { apiFailure, centsToInput, focusInvalid, parseMoney, type FieldErrors } from "@/lib/form";
import { isRemote } from "@/lib/format";
import type { AdminVendorDetail, AdminVendorProfileInput, Currency, FullAddress, VendorTheme } from "@/lib/types";
import { vendorSiteUrl } from "@/lib/vendor-sites";
import { AddressFields, emptyAddress } from "../address-fields";
import { AdminHeader, useAdmin, useOnUnauthorized, useVendor, useVendorLinks } from "./admin-shell";
import { AdminPage } from "./common";
import { adminKeys } from "./query-keys";

const textLink = "rounded-xs font-semibold text-heading underline underline-offset-4 focus-ring";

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

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (!draft) return;
    setBusy(true);
    setFailure(null);
    setSaved(false);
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
      focusInvalid(form);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <AdminHeader title="Store page">
        <ButtonLink href={`/vendors/${vendor.slug}`} target="_blank" variant="secondary" icon={ExportSquare}>View page</ButtonLink>
      </AdminHeader>
      <AdminPage narrow>
        {!vendor.active && <InlineAlert tone="warning">This vendor is inactive, so its page is hidden from the store.</InlineAlert>}
        <FormSections>
          {!draft ? (
            failure ? <InlineAlert tone="error" live title="Couldn't load the store page">{failure}</InlineAlert> : <Skeleton className="h-96" />
          ) : (
            <form onSubmit={submit} noValidate className="flex flex-col gap-6">
              <ThemePicker slug={vendor.slug} value={draft.theme} onChange={set("theme")} error={errors.theme} />
              <FormSection title="About your shop">
                <TextArea
                  id="description"
                  label="About"
                  optional
                  value={draft.description}
                  onChange={set("description")}
                  error={errors.description}
                  hint="A few sentences shown under your name on the store."
                  rows={4}
                  maxLength={1000}
                />
                <TextField id="location" label="Location" optional value={draft.location} onChange={set("location")} error={errors.location} maxLength={100} />
              </FormSection>
              <FormSection title="Logo and banner">
                <div role="img" aria-label="Preview of the banner and logo" className="relative h-32 overflow-hidden rounded-lg bg-primary-subtle md:h-44">
                  {previewable(draft.banner_url) && (
                    <Image src={draft.banner_url} unoptimized={isRemote(draft.banner_url)} alt="" fill sizes="900px" className="object-cover" />
                  )}
                  {previewable(draft.logo_url) && (
                    <span className="absolute bottom-4 left-4 size-16 overflow-hidden rounded-xl border border-divider bg-surface-raised">
                      <Image src={draft.logo_url} unoptimized={isRemote(draft.logo_url)} alt="" fill sizes="64px" className="object-contain" />
                    </span>
                  )}
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField id="logo" label="Logo" optional value={draft.logo_url} onChange={set("logo_url")} error={errors.logo_url} hint="Square image: /path.png or https:// link." maxLength={500} />
                  <TextField id="banner" label="Banner" optional value={draft.banner_url} onChange={set("banner_url")} error={errors.banner_url} hint="Wide image: /path.jpg or https:// link." maxLength={500} />
                </div>
              </FormSection>
              {failure && <InlineAlert tone="error" live>{failure}</InlineAlert>}
              {saved && <InlineAlert tone="success" live>Saved. The store shows the new page now.</InlineAlert>}
              <Button type="submit" className="self-end" pending={busy}>Save page</Button>
            </form>
          )}
          {detail && detail.role === "owner" && <CurrencySettings key={detail.id} detail={detail} onSwitched={setDetail} />}
          {/* A new vendor or currency starts the form over with its own fee, UPS setting and address. */}
          {detail && <ShippingSettings key={`${detail.id}-${detail.currency}`} initial={detail} />}
        </FormSections>
      </AdminPage>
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
    <FormSection
      title="Theme"
      description={
        <>
          The look of your own shop,{" "}
          <a href={shop} target="_blank" className={`${textLink} wrap-anywhere`}>
            {new URL(shop).host}
          </a>
          . It changes when you save the page. Your page on TINGO stays the same.
        </>
      }
    >
      <RadioGroup
        id="theme"
        label="Theme"
        hideLabel
        cards
        columns
        value={value}
        onChange={onChange}
        error={error}
        options={themes.map((t) => ({ value: t.id, label: t.name, hint: t.text, media: <ThemePicture theme={t.id} /> }))}
      />
    </FormSection>
  );
}

/** A small drawing of the shop's home page, in the theme's own colours and corners (data-vendor-theme, styles/). */
function ThemePicture({ theme }: { theme: VendorTheme }) {
  const photo = "bg-surface-neutral rounded-lg";
  return (
    <span data-vendor-theme={theme} aria-hidden="true" className="flex flex-col gap-2 h-36 overflow-hidden border border-control bg-surface-page p-3">
      {theme === "gallery" ? (
        <>
          <span className="grid grid-cols-3 h-16 shrink-0">
            <span className="bg-surface-neutral" />
            <span className="bg-control" />
            <span className="bg-surface-neutral" />
          </span>
          <span className="flex items-end justify-between">
            <span className="flex flex-col gap-1.5">
              <span className="h-1.5 w-28 bg-heading" />
              <span className="h-1.5 w-20 bg-heading" />
            </span>
            <span className="h-4 w-12 rounded-full bg-primary" />
          </span>
          <span className="grid grid-cols-2 gap-2 flex-1">
            <span className={photo} />
            <span className={photo} />
          </span>
        </>
      ) : (
        <>
          <span className="relative h-12 shrink-0 rounded-lg bg-gradient-to-br from-primary to-primary-deep">
            <span className="absolute left-2 bottom-2 size-5 rounded bg-surface-raised" />
          </span>
          <span className="grid grid-cols-3 gap-2 flex-1">
            {[0, 1, 2].map((i) => (
              <span key={i} className="flex flex-col gap-1.5 rounded-lg border border-control bg-surface-raised p-1.5">
                <span className="flex-1 rounded bg-surface-neutral" />
                <span className="h-1 w-3/4 bg-muted" />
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
const currencies = Object.entries(currencyNames).map(([code, label]) => ({ value: code as Currency, label }));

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
    <FormSection title="Currency" description="Your prices, delivery fee and new orders are in this currency. Past orders keep theirs.">
      <SelectField
        id="currency"
        label="You sell in"
        value={picked}
        onChange={(v) => {
          setPicked(v);
          setHidden(null);
          setFailure(null);
        }}
        options={currencies}
      />
      {picked !== detail.currency && (
        <>
          <InlineAlert tone="warning" live>
            {detail.currency === "USD"
              ? "Switching hides your active products until you enter new prices, sets your delivery fee to 0 and turns off UPS, which needs prices in dollars."
              : "Switching hides your active products until you enter new prices, and sets your delivery fee to 0."}
          </InlineAlert>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={() => setPicked(detail.currency)} disabled={busy}>Cancel</Button>
            <Button onClick={switchCurrency} pending={busy}>Switch to {currencyNames[picked]}</Button>
          </div>
        </>
      )}
      {failure && <InlineAlert tone="error" live>{failure}</InlineAlert>}
      {hidden !== null && (
        <InlineAlert tone="success" live>
          You now sell in {currencyNames[detail.currency]}.{" "}
          {hidden > 0 && (
            <>
              {hidden === 1 ? "1 product is" : `${hidden} products are`} hidden until you enter a new price and set the status to active.{" "}
              <Link href={links.products} className={textLink}>
                Go to products
              </Link>
            </>
          )}
        </InlineAlert>
      )}
    </FormSection>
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
  const [note, setNote] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const usd = initial.currency === "USD";

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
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
      return focusInvalid(form);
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
      setNote({ tone: "success", text: "Shipping settings saved." });
    } catch (err) {
      if (onUnauthorized(err)) return;
      const { fields, message } = apiFailure(err);
      setErrors(fields);
      setNote({ tone: "error", text: message });
      focusInvalid(form);
    } finally {
      setBusy(false);
    }
  }

  // Address errors come back as ship_from.<field>; AddressFields wants bare field names.
  const addressErrors = Object.fromEntries(
    Object.entries(errors).filter(([k]) => k.startsWith("ship_from.")).map(([k, v]) => [k.slice("ship_from.".length), v]),
  );

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-6">
      <FormSection
        title="Shipping"
        description={
          <>
            {usd ? "Customers choose cash on delivery or UPS at checkout." : "Your orders go out cash on delivery. UPS is only for shops that sell in US dollars."} With several
            vendors in one order, each vendor&apos;s fee is added.
          </>
        }
      >
        <TextField
          id="cod_fee"
          label={usd ? "Cash-on-delivery fee per order (USD)" : areas ? "Inside the valley (NPR)" : "Delivery fee per order (NPR)"}
          inputMode="decimal"
          value={fee}
          onChange={setFee}
          error={errors.cod_fee_cents}
          hint="0 for free delivery."
        />
        {!usd && <Checkbox label="Different fee outside Kathmandu Valley" checked={areas} onChange={setAreas} />}
        {areas && (
          <TextField
            id="outside_valley_fee"
            label="Outside the valley (NPR)"
            inputMode="decimal"
            value={outsideFee}
            onChange={setOutsideFee}
            error={errors.outside_valley_fee_cents}
            hint="0 for free delivery."
          />
        )}
        {usd && (
          <Checkbox
            label="Ship with UPS"
            hint={errors.shipping_carrier ? undefined : "Off means cash on delivery only, and UPS is not offered for carts with your products."}
            error={errors.shipping_carrier}
            checked={ups}
            onChange={setUps}
          />
        )}
      </FormSection>
      {usd && (
        <FormSection title="Ship-from address" description="Where UPS picks up. Needed for UPS rates.">
          <AddressFields idPrefix="ship_from" value={shipFrom} onChange={setShipFrom} errors={addressErrors} />
        </FormSection>
      )}
      {note && <InlineAlert tone={note.tone} live>{note.text}</InlineAlert>}
      <Button type="submit" className="self-end" pending={busy}>Save shipping</Button>
    </form>
  );
}
