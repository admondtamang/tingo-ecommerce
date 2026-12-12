"use client";

import { Search } from "lucide-react";
import { useEffect, useState } from "react";

/** Search box that updates the list 250 ms after typing stops. */
export function SearchInput({ value, onChange, label, placeholder, className = "" }: { value: string; onChange: (q: string) => void; label: string; placeholder: string; className?: string }) {
  const [text, setText] = useState(value);
  // The URL changed from elsewhere (back button, cleared filters): show it.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing the box with the URL
  useEffect(() => setText(value), [value]);
  useEffect(() => {
    if (text.trim() === value) return;
    const t = setTimeout(() => onChange(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text, value, onChange]);
  return (
    <label className={`relative ${className}`}>
      <span className="sr-only">{label}</span>
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-on-surface-variant" aria-hidden="true" />
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        maxLength={100}
        className="w-full h-10 rounded-lg border border-outline-variant bg-surface-container-lowest pl-9 pr-3 font-body text-body-md focus:outline-none focus:border-primary"
      />
    </label>
  );
}

/** A compact labelled select for list filters. */
export function FilterSelect({ id, label, value, onChange, children, className = "" }: { id: string; label: string; value: string; onChange: (v: string) => void; children: React.ReactNode; className?: string }) {
  return (
    <label htmlFor={id} className={`flex items-center gap-2 font-body text-body-sm text-on-surface-variant ${className}`}>
      <span className="whitespace-nowrap">{label}</span>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 min-w-0 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 font-body text-body-md text-on-surface"
      >
        {children}
      </select>
    </label>
  );
}

/** A date input for a list's from/to filter. */
export function DateFilter({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label htmlFor={id} className="flex items-center gap-2 font-body text-body-sm text-on-surface-variant">
      <span>{label}</span>
      <input
        id={id}
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 font-body text-body-md text-on-surface"
      />
    </label>
  );
}
