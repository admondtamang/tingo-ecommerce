"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import { cx } from "./cx";
import { IconButton } from "./button";
import { Eye, EyeSlash, type Icon } from "./icons";

export type FieldChrome = {
  id: string;
  label: ReactNode;
  /** Adds " *". */
  required?: boolean;
  /** Adds "(Optional)". */
  optional?: boolean;
  hint?: ReactNode;
  error?: string;
  className?: string;
};

/** Label above, control, then the error or the hint. The control takes `fieldAria(...)`, which links them. */
export function Field({ id, label, required, optional, hint, error, className, end, disabled, children }: FieldChrome & { end?: ReactNode; disabled?: boolean; children: ReactNode }) {
  return (
    <div className={cx("flex min-w-0 flex-col gap-1 font-sans", className)}>
      <span className="flex flex-wrap justify-between gap-x-2">
        <label htmlFor={id} id={`${id}-label`} className={cx("text-body-1 text-subtitle", disabled && "opacity-70")}>
          {label}
          {required && " *"}
          {optional && <span className="text-placeholder"> (Optional)</span>}
        </label>
        {end}
      </span>
      {children}
      <FieldNote id={id} error={error} hint={hint} />
    </div>
  );
}

/** The error, or else the hint, of the field with this id. */
export function FieldNote({ id, error, hint }: { id: string; error?: string; hint?: ReactNode }) {
  if (error) return <p id={`${id}-err`} className="font-sans text-body-1 text-error">{error}</p>;
  if (hint) return <p id={`${id}-hint`} className="font-sans text-body-1 text-muted">{hint}</p>;
  return null;
}

export function fieldAria({ id, error, hint, required }: Pick<FieldChrome, "id" | "error" | "hint" | "required">) {
  return {
    id,
    "aria-invalid": error ? true : undefined,
    "aria-required": required || undefined,
    "aria-describedby": error ? `${id}-err` : hint ? `${id}-hint` : undefined,
  } as const;
}

/** The box every field shares: border, corners and states. */
export const fieldBox =
  "rounded-md border border-control bg-surface-raised text-field font-sans text-body transition-colors duration-150 placeholder:text-placeholder hover:border-control-hover " +
  "outline-none focus-visible:border-focus aria-expanded:border-focus aria-invalid:border-error " +
  "disabled:cursor-not-allowed disabled:border-control disabled:bg-surface-disabled disabled:text-disabled data-disabled:cursor-not-allowed data-disabled:bg-surface-disabled data-disabled:text-disabled";

type InputProps = Omit<ComponentProps<"input">, "onChange" | "value" | "id" | "size" | "prefix"> &
  FieldChrome & {
    value: string;
    onChange: (value: string) => void;
    /** 16px, before the text. */
    icon?: Icon;
    /** A unit or a symbol, such as "$" or "kg". */
    prefix?: ReactNode;
    suffix?: ReactNode;
  };

export function TextField({ id, label, required, optional, hint, error, className, icon: I, prefix, suffix, onChange, disabled, ...rest }: InputProps) {
  const input = (
    <input
      {...rest}
      {...fieldAria({ id, error, hint, required })}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className={cx(fieldBox, "h-9 w-full px-3 py-1.5", I && "pl-8", !!prefix && "pl-9", !!suffix && "pr-12")}
    />
  );
  return (
    <Field id={id} label={label} required={required} optional={optional} hint={hint} error={error} className={className} disabled={disabled}>
      {I || prefix || suffix ? (
        <span className="relative block">
          {I && <I className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-placeholder" aria-hidden="true" />}
          {prefix && <Addon side="left">{prefix}</Addon>}
          {input}
          {suffix && <Addon side="right">{suffix}</Addon>}
        </span>
      ) : (
        input
      )}
    </Field>
  );
}

function Addon({ side, children }: { side: "left" | "right"; children: ReactNode }) {
  return (
    <span className={cx("pointer-events-none absolute top-1/2 -translate-y-1/2 text-body-1 font-medium text-muted", side === "left" ? "left-3" : "right-3")} aria-hidden="true">
      {children}
    </span>
  );
}

export function PasswordField({ id, label, required, hint, error, className, onChange, ...rest }: Omit<InputProps, "type" | "icon" | "prefix" | "suffix" | "optional">) {
  const [shown, setShown] = useState(false);
  return (
    <Field id={id} label={label} required={required} hint={hint} error={error} className={className}>
      <span className="relative block">
        <input
          {...rest}
          {...fieldAria({ id, error, hint, required })}
          type={shown ? "text" : "password"}
          onChange={(e) => onChange(e.target.value)}
          className={cx(fieldBox, "h-9 w-full py-1.5 pl-3 pr-10")}
        />
        <IconButton
          label={shown ? "Hide password" : "Show password"}
          icon={shown ? EyeSlash : Eye}
          onClick={() => setShown((s) => !s)}
          className="absolute! right-0.5 top-1/2 -translate-y-1/2"
        />
      </span>
    </Field>
  );
}

type TextAreaProps = Omit<ComponentProps<"textarea">, "onChange" | "value" | "id"> & FieldChrome & { value: string; onChange: (value: string) => void };

/** With `maxLength`, says how much of it is used. */
export function TextArea({ id, label, required, optional, hint, error, className, onChange, disabled, ...rest }: TextAreaProps) {
  return (
    <Field
      id={id}
      label={label}
      required={required}
      optional={optional}
      hint={hint}
      error={error}
      className={className}
      disabled={disabled}
      end={rest.maxLength && <span className="text-body-1 text-muted tabular-nums">{rest.value.length} of {rest.maxLength} characters used</span>}
    >
      <textarea
        rows={3}
        {...rest}
        {...fieldAria({ id, error, hint, required })}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className={cx(fieldBox, "min-h-20 w-full resize-y px-3 py-2")}
      />
    </Field>
  );
}
