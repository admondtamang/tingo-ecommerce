"use client";

import { useEffect, useId, useRef, useState } from "react";
import { MapPin, Search } from "lucide-react";
import { ApiRequestError, searchAddresses } from "@/lib/api";
import { COUNTRIES } from "@/lib/countries";
import type { FullAddress } from "@/lib/types";
import { FieldErrors, SelectField, TextField } from "./form";
import { cls } from "./ui";

export const emptyAddress = (country = "US"): FullAddress => ({
  line1: "",
  line2: "",
  dependent_locality: "",
  city: "",
  state: "",
  state_code: "",
  postal_code: "",
  country_code: country,
  lat: null,
  lng: null,
  place_id: "",
  provider: "manual",
  formatted: "",
});

/** Fields that describe *where* the place is; editing one makes a picked suggestion's location stale. */
const LOCATION_FIELDS = new Set<keyof FullAddress>(["line1", "dependent_locality", "city", "state", "postal_code", "country_code"]);

type Props = {
  /** Prefix for element ids, e.g. "ship" or "billing". */
  idPrefix: string;
  value: FullAddress;
  onChange: (next: FullAddress) => void;
  /** Field errors keyed by address field name (line1, city, …), without a prefix. */
  errors?: FieldErrors;
};

/**
 * Structured address entry: an autocomplete search (OpenStreetMap via the API) that fills every field, plus the
 * fields themselves, always editable. Manual entry works when search is off or finds nothing.
 */
export function AddressFields({ idPrefix, value, onChange, errors = {} }: Props) {
  const id = (f: string) => `${idPrefix}-${f}`;

  function set<K extends keyof FullAddress>(field: K, v: FullAddress[K]) {
    const next = { ...value, [field]: v };
    if (LOCATION_FIELDS.has(field) && value.provider === "photon") {
      // Typed over a picked suggestion: keep the text, drop the now-unreliable location.
      Object.assign(next, { provider: "manual", place_id: "", lat: null, lng: null });
    }
    if (field === "state") next.state_code = "";
    next.formatted = "";
    onChange(next);
  }

  return (
    <div className="flex flex-col gap-4">
      <AddressSearch idPrefix={idPrefix} country={value.country_code} onPick={onChange} />
      <TextField id={id("line1")} label="Street address" autoComplete="address-line1" value={value.line1}
        onChange={(v) => set("line1", v)} error={errors.line1} />
      <TextField id={id("line2")} label="Apartment, suite, building" optional autoComplete="address-line2"
        value={value.line2} onChange={(v) => set("line2", v)} error={errors.line2} />
      <TextField id={id("dependent_locality")} label="Area, ward or neighbourhood" optional autoComplete="address-level3"
        value={value.dependent_locality} onChange={(v) => set("dependent_locality", v)} error={errors.dependent_locality} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id={id("city")} label="City" autoComplete="address-level2" value={value.city}
          onChange={(v) => set("city", v)} error={errors.city} />
        <TextField id={id("state")} label="State or province" autoComplete="address-level1" value={value.state}
          onChange={(v) => set("state", v)} error={errors.state} />
        <TextField id={id("postal_code")} label="Postal code" autoComplete="postal-code" value={value.postal_code}
          onChange={(v) => set("postal_code", v)} error={errors.postal_code} />
        <SelectField id={id("country_code")} label="Country" value={value.country_code}
          onChange={(v) => set("country_code", v)} error={errors.country_code}>
          <option value="">Choose a country</option>
          {COUNTRIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </SelectField>
      </div>
    </div>
  );
}

type SearchState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "results"; items: FullAddress[] }
  | { kind: "off" }
  | { kind: "error"; message: string };

/** ARIA combobox: type ≥ 3 characters, arrows to move, Enter to pick, Escape to close. */
function AddressSearch({ idPrefix, country, onPick }: { idPrefix: string; country: string; onPick: (a: FullAddress) => void }) {
  const listId = useId();
  const inputId = `${idPrefix}-search`;
  const [q, setQ] = useState("");
  const [state, setState] = useState<SearchState>({ kind: "idle" });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 3) return; // shown as idle (see `current` below)
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      setState({ kind: "loading" });
      searchAddresses(term, country, ctrl.signal).then(
        (r) => {
          setState(r.enabled ? { kind: "results", items: r.items } : { kind: "off" });
          setActive(-1);
        },
        (err) => {
          if (ctrl.signal.aborted) return;
          const message =
            err instanceof ApiRequestError && err.status === 429
              ? "Too many searches. Wait a moment or type the address below."
              : "Address search isn't available right now. Please type the address below.";
          setState({ kind: "error", message });
        },
      );
    }, 300);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q, country]);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  if (state.kind === "off") return null; // autocomplete turned off on the server: manual entry only

  const current: SearchState = q.trim().length < 3 ? { kind: "idle" } : state;
  const items = current.kind === "results" ? current.items : [];
  const showList = open && items.length > 0;

  function pick(a: FullAddress) {
    onPick(a);
    setQ("");
    setOpen(false);
    setState({ kind: "idle" });
  }

  function onKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" && items.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % items.length);
    } else if (e.key === "ArrowUp" && items.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i <= 0 ? items.length - 1 : i - 1));
    } else if (e.key === "Enter" && showList && active >= 0) {
      e.preventDefault();
      pick(items[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  const status =
    current.kind === "loading"
      ? "Searching…"
      : current.kind === "error"
        ? current.message
        : current.kind === "results" && items.length === 0
          ? "No matches. Type the address below."
          : current.kind === "results"
            ? `${items.length} suggestion${items.length === 1 ? "" : "s"}. Use the arrow keys to choose.`
            : "";

  return (
    <div ref={boxRef} className="relative">
      <label htmlFor={inputId} className={cls.label}>
        Find your address
      </label>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-[18px] text-on-surface-variant" aria-hidden="true" />
        <input
          id={inputId}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          aria-describedby={`${inputId}-status`}
          autoComplete="off"
          placeholder="Start typing a street, place or postcode"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
          className={`${cls.input} pl-10`}
        />
      </div>
      <p id={`${inputId}-status`} aria-live="polite" className="mt-1 min-h-5 font-body text-body-sm text-on-surface-variant">
        {status}
      </p>
      {showList && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Address suggestions"
          className={`${cls.card} absolute z-20 left-0 right-0 top-[76px] max-h-72 overflow-auto py-1 shadow-lg`}
        >
          {items.map((a, i) => (
            <li
              key={`${a.place_id}-${i}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(a)}
              onMouseEnter={() => setActive(i)}
              className={`flex gap-2 px-3 py-2.5 cursor-pointer font-body text-body-md ${
                i === active ? "bg-surface-container-low" : ""
              }`}
            >
              <MapPin className="size-[18px] mt-0.5 shrink-0 text-on-surface-variant" aria-hidden="true" />
              <span className="min-w-0">{a.formatted}</span>
            </li>
          ))}
          <li role="presentation" className="px-3 pt-1 pb-1.5 font-body text-body-sm text-on-surface-variant">
            © OpenStreetMap contributors
          </li>
        </ul>
      )}
    </div>
  );
}
