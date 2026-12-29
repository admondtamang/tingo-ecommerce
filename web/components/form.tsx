"use client";

import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { ApiRequestError, errorMessage } from "@/lib/api";
import { cls } from "./ui";

export type FieldErrors = Record<string, string>;

/** Splits an API failure into per-field messages and one summary message. */
export function apiFailure(err: unknown): { fields: FieldErrors; message: string } {
  const fields = err instanceof ApiRequestError && err.fields ? err.fields : {};
  const message = Object.keys(fields).length ? "Please fix the highlighted fields." : errorMessage(err);
  return { fields, message };
}

type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  optional?: boolean;
};

export function TextField({ id, label, value, onChange, error, hint, optional, className = "", ...rest }: InputProps) {
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className={cls.label}>
        {label} {optional && <span className="font-normal text-on-surface-variant">(optional)</span>}
      </label>
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error}
        aria-describedby={describedBy}
        className={cls.input}
        {...rest}
      />
      <FieldNote id={id} error={error} hint={hint} />
    </div>
  );
}

export function PasswordField(props: Omit<InputProps, "type">) {
  const [shown, setShown] = useState(false);
  const { id, label, value, onChange, error, hint, className = "", ...rest } = props;
  return (
    <div className={className}>
      <label htmlFor={id} className={cls.label}>
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={shown ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined}
          className={`${cls.input} pr-12`}
          {...rest}
        />
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-label={shown ? "Hide password" : "Show password"}
          className="absolute right-2 top-1/2 -translate-y-1/2 size-9 grid place-items-center rounded-lg text-on-surface-variant hover:bg-surface-container-low"
        >
          {shown ? <EyeOff className="size-[18px]" aria-hidden="true" /> : <Eye className="size-[18px]" aria-hidden="true" />}
        </button>
      </div>
      <FieldNote id={id} error={error} hint={hint} />
    </div>
  );
}

export function SelectField({
  id,
  label,
  value,
  onChange,
  error,
  children,
  className = "",
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={id} className={cls.label}>
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-err` : undefined}
        className={`${cls.input} pr-8`}
      >
        {children}
      </select>
      <FieldNote id={id} error={error} />
    </div>
  );
}

export function FieldNote({ id, error, hint }: { id: string; error?: string; hint?: string }) {
  if (error) {
    return (
      <p id={`${id}-err`} className="mt-1 font-body text-body-sm text-error">
        {error}
      </p>
    );
  }
  if (hint) {
    return (
      <p id={`${id}-hint`} className="mt-1 font-body text-body-sm text-on-surface-variant">
        {hint}
      </p>
    );
  }
  return null;
}

/** An amount typed in a form, with or without $ or Rs ↔ integer cents. Returns NaN for anything that isn't a price. */
export function parseMoney(s: string): number {
  const t = s.trim().replace(/^(\$|Rs\.?)\s*/i, "").replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return NaN;
  return Math.round(Number(t) * 100);
}

export function centsToInput(c: number | null | undefined): string {
  return c == null ? "" : (c / 100).toFixed(2);
}
