"use client";

import { Combobox as Base } from "@base-ui/react/combobox";
import type { ReactNode } from "react";
import { cx } from "./cx";
import { Field, fieldAria, fieldBox, type FieldChrome } from "./field";
import { Add, ArrowDown2, SearchNormal1 } from "./icons";
import { usePortalContainer } from "./portal";
import { listItem, listPopup } from "./select";
import { Tick } from "./tick";
import { popupMotion } from "./tooltip";

export type ComboOption<V extends string = string> = { value: V; label: string; /** Second line. */ note?: string; disabled?: boolean };

type Shared<V extends string> = {
  options: ComboOption<V>[];
  placeholder?: string;
  empty?: string;
  disabled?: boolean;
};

const byValue = (a: ComboOption, b: ComboOption) => a.value === b.value;

/** The open menu: a search box on top, unless the field itself is the search. */
export function Menu({ search, empty = "Nothing found", className, row }: { search?: string; empty?: string; className?: string; /** Another look for an option. */ row?: (o: ComboOption) => ReactNode }) {
  const container = usePortalContainer();
  return (
    <Base.Portal container={container}>
      <Base.Positioner sideOffset={5} align="start" className="z-60 outline-none">
        <Base.Popup className={cx(listPopup, popupMotion, "max-w-(--available-width) overflow-hidden", className ?? "w-(--anchor-width)")}>
          {search && (
            <div className="relative border-b border-divider">
              <SearchNormal1 className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-placeholder" aria-hidden="true" />
              <Base.Input placeholder={search} aria-label={search} className="h-9 w-full bg-transparent pl-9 pr-3 text-field text-body outline-none placeholder:text-placeholder" />
            </div>
          )}
          <Base.Empty className="p-4 text-center text-muted empty:hidden">{empty}</Base.Empty>
          <Base.List className="max-h-[min(13.5rem,var(--available-height))] overflow-y-auto overscroll-contain p-1 outline-none empty:hidden">
            {(o: ComboOption) => (
              <Base.Item key={o.value} value={o} disabled={o.disabled} className={listItem}>
                {row ? row(o) : (
                  <span className="min-w-0">
                    {o.label}
                    {o.note && <span className="block text-caption-1 text-muted">{o.note}</span>}
                  </span>
                )}
                <Base.ItemIndicator className="absolute right-2 text-primary-hover">
                  <Tick />
                </Base.ItemIndicator>
              </Base.Item>
            )}
          </Base.List>
        </Base.Popup>
      </Base.Positioner>
    </Base.Portal>
  );
}

/** One of many: a Select whose menu has a search box. */
export function ComboboxField<V extends string>({
  id, label, required, optional, hint, error, className, options, value, onChange, placeholder = "Choose", search = "Search", empty, disabled,
}: Shared<V> & FieldChrome & { value: V | ""; onChange: (value: V) => void; search?: string }) {
  const selected: ComboOption<V> | null = options.find((o) => o.value === value) ?? null;
  return (
    <Field id={id} label={label} required={required} optional={optional} hint={hint} error={error} className={className} disabled={disabled}>
      <Base.Root items={options} value={selected} onValueChange={(o) => o && onChange(o.value as V)} isItemEqualToValue={byValue} autoHighlight disabled={disabled}>
        <Base.Trigger {...fieldAria({ id, error, hint, required })} aria-labelledby={`${id}-label ${id}`} className={cx(fieldBox, "flex h-9 w-full cursor-pointer items-center justify-between gap-2 px-3 text-left")}>
          <span className={cx("truncate", !selected && "text-placeholder")}>{selected?.label ?? placeholder}</span>
          <ArrowDown2 className="size-3 shrink-0 text-icon-default" aria-hidden="true" />
        </Base.Trigger>
        <Menu search={search} empty={empty} />
      </Base.Root>
    </Field>
  );
}

/** Several of many: the chosen ones are chips in the field. */
export function MultiComboboxField<V extends string>({
  id, label, required, optional, hint, error, className, options, value, onChange, placeholder, empty, disabled,
}: Shared<V> & FieldChrome & { value: V[]; onChange: (value: V[]) => void }): ReactNode {
  const selected = options.filter((o) => value.includes(o.value));
  return (
    <Field id={id} label={label} required={required} optional={optional} hint={hint} error={error} className={className} disabled={disabled}>
      <Base.Root multiple items={options} value={selected} onValueChange={(os) => onChange(os.map((o) => o.value))} isItemEqualToValue={byValue} autoHighlight disabled={disabled}>
        <Base.Chips className={cx("flex min-h-9 cursor-text flex-wrap items-center gap-1.5 rounded-md border bg-surface-raised px-2 py-[3px] focus-within:border-focus", error ? "border-error" : "border-control hover:border-control-hover")}>
          {selected.map((o) => (
            <Base.Chip key={o.value} className="inline-flex h-7 items-center gap-1 rounded-sm bg-surface-neutral pl-2 pr-1 text-body-1 text-heading outline-none data-highlighted:outline-2 data-highlighted:outline-focus-ring">
              {o.label}
              <Base.ChipRemove aria-label={`Remove ${o.label}`} className="grid size-5 cursor-pointer place-items-center rounded-full hover:bg-error-subtle hover:text-error">
                <Add className="size-3.5 rotate-45" aria-hidden="true" />
              </Base.ChipRemove>
            </Base.Chip>
          ))}
          <Base.Input {...fieldAria({ id, error, hint, required })} placeholder={selected.length ? undefined : placeholder} className="h-7 min-w-20 flex-1 bg-transparent px-1 text-field text-body outline-none placeholder:text-placeholder" />
        </Base.Chips>
        <Menu empty={empty} />
      </Base.Root>
    </Field>
  );
}
