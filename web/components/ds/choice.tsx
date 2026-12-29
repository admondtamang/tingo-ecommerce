"use client";

import { Checkbox as BaseCheckbox } from "@base-ui/react/checkbox";
import { Radio as BaseRadio } from "@base-ui/react/radio";
import { RadioGroup as BaseRadioGroup } from "@base-ui/react/radio-group";
import { Switch as BaseSwitch } from "@base-ui/react/switch";
import type { ReactNode } from "react";
import { cx } from "./cx";
import { FieldNote } from "./field";
import { Dash, Tick } from "./tick";

const box =
  "inline-flex shrink-0 items-center justify-center rounded-xs border border-focus bg-surface-raised text-on-primary cursor-pointer transition-colors duration-150 focus-ring " +
  "not-data-disabled:hover:border-primary not-data-disabled:hover:bg-primary-subtle data-checked:border-primary data-checked:bg-primary not-data-disabled:data-checked:hover:bg-primary-hover " +
  "data-indeterminate:border-primary data-indeterminate:bg-primary aria-invalid:border-error data-disabled:cursor-not-allowed data-disabled:border-control data-disabled:bg-surface-disabled data-disabled:text-disabled";

type CheckboxProps = {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  indeterminate?: boolean;
  disabled?: boolean;
  error?: string;
};

/** A checkbox with its label. In a table, where a header says what it is for, use `CheckboxOnly`. */
export function Checkbox({ label, hint, className, ...rest }: CheckboxProps & { label: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <label className={cx("inline-flex items-start gap-2 font-sans text-body-1", rest.disabled ? "text-disabled" : "cursor-pointer text-body", className)}>
      <CheckboxOnly {...rest} className="mt-0.5" />
      <span className="min-w-0">
        {label}
        {hint && <span className="block text-muted">{hint}</span>}
        {rest.error && <span className="block text-error">{rest.error}</span>}
      </span>
    </label>
  );
}

export function CheckboxOnly({ id, checked, onChange, indeterminate, disabled, error, className, ...aria }: CheckboxProps & { "aria-label"?: string; className?: string }) {
  return (
    <BaseCheckbox.Root
      {...aria}
      id={id}
      checked={checked}
      onCheckedChange={(c) => onChange(c)}
      indeterminate={indeterminate}
      disabled={disabled}
      aria-invalid={error ? true : undefined}
      className={cx(box, "size-4", className)}
    >
      <BaseCheckbox.Indicator className="flex data-unchecked:hidden">{indeterminate ? <Dash className="size-3" /> : <Tick className="size-3" />}</BaseCheckbox.Indicator>
    </BaseCheckbox.Root>
  );
}

const ring =
  "inline-flex size-4 shrink-0 items-center justify-center rounded-full border border-focus bg-surface-raised cursor-pointer transition-colors duration-150 focus-ring " +
  "not-data-disabled:hover:border-primary data-checked:border-primary data-invalid:border-error data-disabled:cursor-not-allowed data-disabled:opacity-50";

export function RadioDot({ value, id, disabled, className }: { value: string; id?: string; disabled?: boolean; className?: string }) {
  return (
    <BaseRadio.Root value={value} id={id} disabled={disabled} className={cx(ring, className)}>
      <BaseRadio.Indicator className="size-2.5 rounded-full bg-primary data-unchecked:hidden" />
    </BaseRadio.Root>
  );
}

export type RadioOption<V extends string = string> = {
  value: V;
  label: ReactNode;
  hint?: ReactNode;
  /** At the end of the row, such as a price. */
  end?: ReactNode;
  /** With `cards`, above the row: a picture of what the option looks like. */
  media?: ReactNode;
  disabled?: boolean;
};

/**
 * One of a few, all in view. `cards` puts each option in a bordered row, for choices that need an explanation or a price.
 * `label` names the group; hide it when a heading above already does, with `hideLabel`.
 */
export function RadioGroup<V extends string>({
  id, label, hideLabel, required, value, onChange, options, cards, columns, inline, hint, error, disabled, className,
}: {
  id: string;
  label: ReactNode;
  hideLabel?: boolean;
  required?: boolean;
  value: V | "";
  onChange: (value: V) => void;
  options: RadioOption<V>[];
  cards?: boolean;
  /** Cards two in a row, except on phones. */
  columns?: boolean;
  /** Side by side, for short labels. */
  inline?: boolean;
  hint?: ReactNode;
  error?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div className={cx("flex min-w-0 flex-col gap-1 font-sans", className)}>
      <span id={`${id}-label`} className={hideLabel ? "sr-only" : "text-body-1 text-subtitle"}>
        {label}
        {required && " *"}
      </span>
      <BaseRadioGroup
        id={id}
        // Focusable, so a form that failed can move here like to any other invalid field.
        tabIndex={-1}
        aria-invalid={error ? true : undefined}
        aria-labelledby={`${id}-label`}
        aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined}
        value={value}
        onValueChange={(v) => onChange(v as V)}
        disabled={disabled}
        className={cards ? cx("flex flex-col gap-2 rounded-lg focus-ring", columns && "sm:grid sm:grid-cols-2") : inline ? "flex flex-wrap gap-x-6 gap-y-2 py-1.5" : "flex flex-col gap-3 py-1.5"}
      >
        {options.map((o) => (
          <label
            key={o.value}
            className={cx(
              "flex items-start gap-2 text-body-1 text-body",
              o.disabled || disabled ? "cursor-not-allowed" : "cursor-pointer",
              cards && "gap-3 rounded-lg border border-control bg-surface-raised p-3 transition-colors duration-150 has-data-checked:border-primary has-data-checked:bg-primary-subtle",
              cards && !(o.disabled || disabled) && "hover:border-control-hover",
              cards && error && "border-error",
              !!o.media && "flex-wrap content-start",
            )}
          >
            {o.media && <span className="w-full">{o.media}</span>}
            <RadioDot value={o.value} disabled={o.disabled} className="mt-0.5" />
            <span className="min-w-0 flex-1">
              <span className={cards ? "font-semibold text-heading" : undefined}>{o.label}</span>
              {o.hint && <span className="block text-muted">{o.hint}</span>}
            </span>
            {o.end}
          </label>
        ))}
      </BaseRadioGroup>
      <FieldNote id={id} error={error} hint={hint} />
    </div>
  );
}

/** On or off, at once. On is green. For a choice that is saved with a form, use a checkbox. */
export function Switch({
  id, checked, onChange, label, hint, disabled, danger, small, hideLabel, className,
}: {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
  danger?: boolean;
  small?: boolean;
  hideLabel?: boolean;
  className?: string;
}) {
  return (
    <label className={cx("inline-flex items-center gap-2 font-sans text-body-1 text-body", disabled ? "cursor-not-allowed" : "cursor-pointer", className)}>
      <BaseSwitch.Root
        id={id}
        checked={checked}
        onCheckedChange={(c) => onChange(c)}
        disabled={disabled}
        className={cx(
          "inline-flex shrink-0 cursor-pointer rounded-full bg-surface-track-off p-0.5 transition-colors duration-150 focus-ring data-disabled:cursor-not-allowed data-disabled:opacity-50",
          danger ? "data-checked:bg-error" : "data-checked:bg-success",
          small ? "h-5 w-8.5" : "h-6 w-11",
        )}
      >
        <BaseSwitch.Thumb className={cx("rounded-full bg-surface-raised shadow-chip transition-transform duration-150 motion-reduce:transition-none", small ? "size-4 data-checked:translate-x-3.5" : "size-5 data-checked:translate-x-5")} />
      </BaseSwitch.Root>
      <span className={hideLabel ? "sr-only" : "min-w-0"}>
        {label}
        {hint && <span className="block text-muted">{hint}</span>}
      </span>
    </label>
  );
}
