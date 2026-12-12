"use client";

import { useEffect, useRef, useState } from "react";
import { Pencil, Plus, Star, Trash2 } from "lucide-react";
import { addressApi, errorMessage } from "@/lib/api";
import type { SavedAddress, SavedAddressInput } from "@/lib/types";
import { AddressFields, emptyAddress } from "../address-fields";
import { apiFailure, FieldErrors, TextField } from "../form";
import { cls, Notice } from "../ui";

type Editing = { id: string | null; draft: SavedAddressInput };

/** The signed-in customer's saved addresses: add, edit, delete, choose the default. */
export function AddressBook() {
  const [items, setItems] = useState<SavedAddress[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);

  useEffect(() => {
    addressApi.list().then(
      (r) => setItems(r.items),
      (e) => setError(errorMessage(e)),
    );
  }, []);

  async function run(fn: () => Promise<SavedAddress[]>) {
    setError(null);
    try {
      setItems(await fn());
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const reload = async () => (await addressApi.list()).items;

  return (
    <section className={`${cls.card} p-5 md:p-6 flex flex-col gap-4 min-w-0`} aria-labelledby="addresses-h">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="addresses-h" className="text-headline-md font-semibold">
          Addresses
        </h2>
        {!editing && (
          <button
            type="button"
            className={cls.btnSecondary}
            onClick={() =>
              setEditing({ id: null, draft: { ...emptyAddress(), label: "", name: "", phone: "", is_default: false } })
            }
          >
            <Plus className="size-[18px]" aria-hidden="true" />
            Add address
          </button>
        )}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {items === null && !error && <div className="h-24 rounded-lg bg-surface-container animate-pulse" />}

      {editing && (
        <AddressForm
          editing={editing}
          onCancel={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await run(reload);
          }}
        />
      )}

      {items?.length === 0 && !editing && (
        <p className="font-body text-body-md text-on-surface-variant">No saved addresses yet.</p>
      )}
      {items && items.length > 0 && (
        <ul className="flex flex-col divide-y divide-outline-variant">
          {items.map((a) => (
            <li key={a.id} className="flex flex-wrap items-start gap-3 py-3">
              <div className="flex-1 min-w-[12rem]">
                <p className="font-body text-body-md font-semibold">
                  {a.label || a.name || "Address"}
                  {a.is_default && (
                    <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-label-sm font-semibold text-primary">
                      Default
                    </span>
                  )}
                </p>
                {a.label && a.name && <p className="font-body text-body-sm">{a.name}</p>}
                <p className="font-body text-body-sm text-on-surface-variant">{a.formatted}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {!a.is_default && (
                  <button type="button" className={cls.btnSecondary} onClick={() => run(async () => (await addressApi.makeDefault(a.id)).items)}>
                    <Star className="size-[18px]" aria-hidden="true" />
                    Make default
                  </button>
                )}
                <button
                  type="button"
                  className={cls.btnSecondary}
                  aria-label={`Edit ${a.label || a.formatted}`}
                  onClick={() => setEditing({ id: a.id, draft: a })}
                >
                  <Pencil className="size-[18px]" aria-hidden="true" />
                  Edit
                </button>
                <button
                  type="button"
                  className={cls.btnSecondary}
                  aria-label={`Delete ${a.label || a.formatted}`}
                  onClick={() => {
                    if (confirm("Delete this address?")) run(async () => (await addressApi.remove(a.id), reload()));
                  }}
                >
                  <Trash2 className="size-[18px]" aria-hidden="true" />
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AddressForm({ editing, onCancel, onSaved }: { editing: Editing; onCancel: () => void; onSaved: () => Promise<void> }) {
  const [draft, setDraft] = useState(editing.draft);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const set = (patch: Partial<SavedAddressInput>) => setDraft((d) => ({ ...d, ...patch }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      if (editing.id) await addressApi.update(editing.id, draft);
      else await addressApi.create(draft);
      await onSaved();
    } catch (err) {
      const f = apiFailure(err);
      setErrors(f.fields);
      setMessage(f.message);
      // After React renders the errors, focus the first invalid field in page order.
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-lg border border-outline-variant p-4">
      <h3 className="text-title-md font-semibold">{editing.id ? "Edit address" : "New address"}</h3>
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField id="book-label" label="Label" optional placeholder="Home, Work…" value={draft.label}
          onChange={(v) => set({ label: v })} error={errors.label} />
        <TextField id="book-name" label="Recipient name" optional autoComplete="name" value={draft.name}
          onChange={(v) => set({ name: v })} error={errors.name} />
        <TextField id="book-phone" label="Phone" optional type="tel" autoComplete="tel" value={draft.phone}
          onChange={(v) => set({ phone: v })} error={errors.phone} />
      </div>
      <AddressFields idPrefix="book" value={draft} onChange={(a) => set(a)} errors={errors} />
      {!editing.id && (
        <label className="flex items-center gap-2 font-body text-body-md">
          <input type="checkbox" className="size-5 accent-primary" checked={!!draft.is_default}
            onChange={(e) => set({ is_default: e.target.checked })} />
          Make this my default address
        </label>
      )}
      {message && <Notice tone="error">{message}</Notice>}
      <div className="flex gap-2">
        <button type="submit" className={cls.btnPrimary} disabled={busy}>
          {busy ? "Saving…" : "Save address"}
        </button>
        <button type="button" className={cls.btnSecondary} onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
}
