"use client";

import { Select as Base } from "@base-ui/react/select";
import type { ReactNode } from "react";
import { cx } from "./cx";
import { Field, fieldAria, fieldBox, type FieldChrome } from "./field";
import { ArrowDown2 } from "./icons";
import { usePortalContainer } from "./portal";
import { Tick } from "./tick";
import { popupMotion } from "./tooltip";

export type Option<V extends string = string> = { value: V; label: string; disabled?: boolean; /** Small, after the label. */ note?: string };
export type OptionGroup<V extends string = string> = { group: string; options: Option<V>[] };
export type Options<V extends string = string> = (Option<V> | OptionGroup<V>)[];

/** The look of every menu that lists choices: Select, Combobox, the address search. */
export const listPopup = "z-60 min-w-(--anchor-width) rounded-md border border-divider bg-surface-raised font-sans text-body-1 text-body shadow-menu outline-none";
export const listItem =
  "relative flex cursor-pointer items-center rounded-sm py-1.5 pl-2 pr-8 text-body select-none outline-none data-highlighted:bg-surface-pressed data-disabled:cursor-not-allowed data-disabled:opacity-50";
export const listGroupLabel = "px-2 py-1.5 text-caption-1 text-muted";

/** The button of a list's filter (FilterSelect, DateRangeFilter), filled in once it is `set`. The arrow takes the text's colour. */
export const filterTrigger = (set: boolean) =>
  cx(
    "inline-flex h-8 cursor-pointer items-center gap-1 rounded-sm px-2 font-sans text-body-1 whitespace-nowrap transition-colors duration-150 focus-ring [&_svg]:text-current",
    set ? "bg-primary-hover text-on-primary" : "text-body hover:bg-primary-subtle aria-expanded:bg-primary-subtle",
  );

type SelectProps<V extends string> = {
  id?: string;
  value: V | "";
  onChange: (value: V) => void;
  options: Options<V>;
  placeholder?: string;
  /** Says what it is when there is no visible label. */
  "aria-label"?: string;
  /** 32px, or 36px to line up with text fields in a form. */
  size?: "sm" | "md";
  align?: "start" | "end";
  disabled?: boolean;
  className?: string;
  /** Replaces the whole look of the trigger, for vendor themes and table filters. */
  triggerClassName?: string;
  /** Shown in the trigger instead of the chosen option's label. */
  display?: ReactNode;
};

type Aria = { "aria-invalid"?: true; "aria-required"?: true; "aria-describedby"?: string; "aria-labelledby"?: string };

/** One of a few. For more than about 20 options use Combobox, which has a search. */
export function Select<V extends string>({ id, value, onChange, options, placeholder = "Choose", size = "sm", align = "start", disabled, className, triggerClassName, display, ...aria }: SelectProps<V> & Aria) {
  const container = usePortalContainer();
  const flat = options.flatMap((o) => ("group" in o ? o.options : [o]));
  return (
    <Base.Root items={flat} value={value || null} onValueChange={(v) => v !== null && onChange(v as V)} disabled={disabled}>
      <Base.Trigger
        id={id}
        {...aria}
        className={triggerClassName ?? cx(fieldBox, "inline-flex cursor-pointer items-center justify-between gap-2 px-3 text-left", size === "sm" ? "h-8" : "h-9", className)}
      >
        <Base.Value placeholder={placeholder} className="min-w-0 truncate data-placeholder:text-placeholder">{display}</Base.Value>
        <Base.Icon className="shrink-0">
          <ArrowDown2 className="size-3 text-icon-default" aria-hidden="true" />
        </Base.Icon>
      </Base.Trigger>
      <Base.Portal container={container}>
        <Base.Positioner sideOffset={5} align={align} alignItemWithTrigger={false} className="z-60 outline-none">
          <Base.Popup className={cx(listPopup, popupMotion)}>
            <Base.List className="max-h-[min(16.25rem,var(--available-height))] overflow-y-auto overscroll-contain p-1 outline-none">
              {options.map((o) =>
                "group" in o ? (
                  <Base.Group key={o.group}>
                    <Base.GroupLabel className={listGroupLabel}>{o.group}</Base.GroupLabel>
                    {o.options.map((x) => (
                      <Item key={x.value} option={x} />
                    ))}
                  </Base.Group>
                ) : (
                  <Item key={o.value} option={o} />
                ),
              )}
            </Base.List>
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}

function Item({ option: { value, label, disabled, note } }: { option: Option }) {
  return (
    <Base.Item value={value} disabled={disabled} className={listItem}>
      <Base.ItemText>{label}</Base.ItemText>
      {note && <span className="ml-3 text-caption-1 text-muted">{note}</span>}
      <Base.ItemIndicator className="absolute right-2 text-primary-hover">
        <Tick />
      </Base.ItemIndicator>
    </Base.Item>
  );
}

export function SelectField<V extends string>({ id, label, required, optional, hint, error, className, disabled, ...rest }: Omit<SelectProps<V>, "id" | "aria-label" | "size" | "className" | "triggerClassName"> & FieldChrome): ReactNode {
  return (
    <Field id={id} label={label} required={required} optional={optional} hint={hint} error={error} className={className} disabled={disabled}>
      <Select {...rest} {...fieldAria({ id, error, hint, required })} aria-labelledby={`${id}-label`} disabled={disabled} size="md" className="w-full" />
    </Field>
  );
}
