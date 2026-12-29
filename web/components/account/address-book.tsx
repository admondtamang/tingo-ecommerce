"use client";

import { useEffect, useRef, useState } from "react";
import { addressApi, errorMessage } from "@/lib/api";
import { apiFailure, focusInvalid, type FieldErrors } from "@/lib/form";
import type { SavedAddress, SavedAddressInput } from "@/lib/types";
import { AddressFields, emptyAddress } from "../address-fields";
import { Badge } from "../ds/badge";
import { Button } from "../ds/button";
import { Card } from "../ds/card";
import { Checkbox } from "../ds/choice";
import { useConfirm } from "../ds/dialog";
import { DropdownMenu } from "../ds/dropdown-menu";
import { EmptyState } from "../ds/empty-state";
import { TextField } from "../ds/field";
import { Add, Edit2, Location, Star1, Trash } from "../ds/icons";
import { InlineAlert } from "../ds/inline-alert";
import { PhoneNumberField } from "../ds/phone-number-input";
import { SidePanel } from "../ds/side-panel";
import { Skeleton } from "../ds/spinner";

const newAddress = (): SavedAddressInput => ({ ...emptyAddress(), label: "", name: "", phone: "", is_default: false });

/** The signed-in customer's saved addresses: add, edit, delete, choose the default. */
export function AddressBook() {
  const [items, setItems] = useState<SavedAddress[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<{ open: boolean; id: string | null }>({ open: false, id: null });
  const [draft, setDraft] = useState(newAddress);
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [ask, question] = useConfirm();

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

  function edit(id: string | null, start: SavedAddressInput) {
    setDraft(start);
    setDirty(false);
    setErrors({});
    setMessage(null);
    setPanel({ open: true, id });
  }
  const close = () => setPanel((p) => ({ ...p, open: false })); // the id stays while the panel slides out

  function set(patch: Partial<SavedAddressInput>) {
    setDraft((d) => ({ ...d, ...patch }));
    setDirty(true);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      if (panel.id) await addressApi.update(panel.id, draft);
      else await addressApi.create(draft);
      close();
      await run(reload);
    } catch (err) {
      const f = apiFailure(err);
      setErrors(f.fields);
      setMessage(f.message);
      focusInvalid(formRef.current);
    } finally {
      setBusy(false);
    }
  }

  async function remove(a: SavedAddress) {
    if (await ask({ title: "Delete this address?", text: a.formatted, action: "Delete address", destructive: true })) {
      await run(async () => (await addressApi.remove(a.id), reload()));
    }
  }

  return (
    <Card as="section" className="flex min-w-0 flex-col gap-4 font-sans text-body-1 text-body" aria-labelledby="addresses-h">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="addresses-h" className="font-heading text-h6 text-heading">
          Addresses
        </h2>
        <Button variant="secondary" size="sm" icon={Add} onClick={() => edit(null, newAddress())}>
          Add address
        </Button>
      </div>
      {error && <InlineAlert tone="error" live>{error}</InlineAlert>}
      {items === null && !error && <Skeleton className="h-24" />}
      {items?.length === 0 && (
        <EmptyState small as="h3" icon={Location} title="No saved addresses">
          Save one to fill in the checkout faster.
        </EmptyState>
      )}
      {items && items.length > 0 && (
        <ul className="flex flex-col divide-y divide-divider">
          {items.map((a) => (
            <li key={a.id} className="flex items-start gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 font-semibold text-heading">
                  {a.label || a.name || "Address"}
                  {a.is_default && <Badge>Default</Badge>}
                </p>
                {a.label && a.name && <p>{a.name}</p>}
                <p className="text-muted">{a.formatted}</p>
              </div>
              <DropdownMenu
                label={`Actions for ${a.label || a.formatted}`}
                items={[
                  { label: "Edit", icon: Edit2, onSelect: () => edit(a.id, a) },
                  ...(a.is_default ? [] : [{ label: "Make default", icon: Star1, onSelect: () => run(async () => (await addressApi.makeDefault(a.id)).items) }]),
                ]}
                danger={[{ label: "Delete", icon: Trash, onSelect: () => remove(a) }]}
              />
            </li>
          ))}
        </ul>
      )}

      <SidePanel open={panel.open} onClose={close} title={panel.id ? "Edit address" : "New address"} formId="address-form" saveLabel="Save address" pending={busy} dirty={dirty} wide>
        <form id="address-form" ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-4">
          {message && <InlineAlert tone="error" live>{message}</InlineAlert>}
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField id="book-label" label="Label" optional placeholder="Home, Work…" value={draft.label} onChange={(v) => set({ label: v })} error={errors.label} />
            <TextField id="book-name" label="Recipient name" optional autoComplete="name" value={draft.name} onChange={(v) => set({ name: v })} error={errors.name} />
          </div>
          <PhoneNumberField id="book-phone" label="Phone" optional value={draft.phone} onChange={(v) => set({ phone: v })} error={errors.phone} />
          <AddressFields idPrefix="book" value={draft} onChange={set} errors={errors} />
          {!panel.id && <Checkbox label="Make this my default address" checked={!!draft.is_default} onChange={(c) => set({ is_default: c })} />}
        </form>
      </SidePanel>
      {question}
    </Card>
  );
}
