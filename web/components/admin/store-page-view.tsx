"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { adminApi, errorMessage } from "@/lib/api";
import { isRemote } from "@/lib/format";
import type { AdminVendorProfileInput } from "@/lib/types";
import { TextField, apiFailure, type FieldErrors } from "../form";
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
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    adminApi
      .vendor(vendor.id)
      .then((v) => alive && setDraft({ location: v.location, description: v.description, logo_url: v.logo_url, banner_url: v.banner_url }))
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
      setDraft({ location: v.location, description: v.description, logo_url: v.logo_url, banner_url: v.banner_url });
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
      </div>
    </>
  );
}
