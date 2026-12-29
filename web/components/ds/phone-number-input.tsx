"use client";

import { Combobox as Base } from "@base-ui/react/combobox";
import { getCountryCallingCode, isSupportedCountry, type CountryCode } from "libphonenumber-js/min";
import { useRef, useState, type ChangeEvent } from "react";
import { COUNTRIES, countryName } from "@/lib/countries";
import { caretAt, movePhone, openPhone, typePhone, type Phone } from "@/lib/phone";
import { Menu, type ComboOption } from "./combobox";
import { cx } from "./cx";
import { Field, fieldAria, type FieldChrome } from "./field";
import { ArrowDown2 } from "./icons";

const countries: ComboOption[] = COUNTRIES.flatMap(({ code, name }) => (isSupportedCountry(code) ? { value: code, label: name, note: `+${getCountryCallingCode(code)}` } : []));

type PhoneNumberFieldProps = FieldChrome & {
  /** "+9779812345678" once the number is possible, or else what was typed. An older free-text number is shown as it is. */
  value: string;
  onChange: (value: string) => void;
  /** Where a number without a country code is from, until someone chooses. */
  defaultCountry?: string;
  disabled?: boolean;
  autoComplete?: string;
};

/** A phone number with its country in front, spaced the way that country writes it. */
export function PhoneNumberField({ id, label, required, optional, hint, error, className, value, onChange, defaultCountry = "US", disabled, autoComplete = "tel" }: PhoneNumberFieldProps) {
  const [phone, setPhone] = useState(() => openPhone(value));
  const input = useRef<HTMLInputElement>(null);
  const { contains } = Base.useFilter();
  if (value !== phone.value) setPhone(openPhone(value)); // changed from outside, not by us

  const country: CountryCode = phone.country ?? (isSupportedCountry(defaultCountry) ? defaultCountry : "US");
  const code = `+${getCountryCallingCode(country)}`;
  const put = (next: Phone) => {
    setPhone(next);
    if (next.value !== value) onChange(next.value);
  };
  const type = ({ target }: ChangeEvent<HTMLInputElement>) => {
    const behind = target.value.slice(target.selectionStart ?? target.value.length).replace(/\D/g, "").length;
    const next = typePhone(target.value, country);
    // Set here, before React does, so the cursor can stay behind the digit it was behind.
    target.value = next.text;
    const at = caretAt(next.text, behind);
    target.setSelectionRange(at, at);
    put(next);
  };

  return (
    <Field id={id} label={label} required={required} optional={optional} hint={hint} error={error} className={className} disabled={disabled}>
      <div
        className={cx(
          "flex h-9 rounded-md border transition-colors duration-150",
          disabled ? "border-control bg-surface-disabled text-disabled" : cx("bg-surface-raised text-body", error ? "border-error" : "border-control hover:border-control-hover focus-within:border-focus"),
        )}
      >
        <Base.Root
          items={countries}
          value={countries.find((c) => c.value === country) ?? null}
          onValueChange={(c) => c && c.value !== country && put(movePhone(phone, c.value as CountryCode))}
          onOpenChange={(open, { reason }) => {
            if (!open && reason === "item-press") input.current?.focus(); // the number is next
          }}
          filter={(c: ComboOption, query) => contains(c, query, (o) => `${o.label} ${o.note} ${o.value}`)}
          autoHighlight
          disabled={disabled}
        >
          <Base.Trigger
            aria-label={`Country: ${countryName(country)}, ${code}`}
            className={cx(
              "relative flex shrink-0 cursor-pointer items-center gap-1 rounded-l-[5px] px-2 text-field focus-ring focus-visible:-outline-offset-1 hover:bg-surface-muted aria-expanded:bg-surface-muted data-disabled:pointer-events-none",
              "after:absolute after:top-1/2 after:right-0 after:h-4.5 after:w-px after:-translate-y-1/2 after:bg-control",
            )}
          >
            <span translate="no" className="min-w-5 text-caption-1 font-medium">{country}</span>
            <span translate="no">{code}</span>
            <ArrowDown2 className="size-3" aria-hidden="true" />
          </Base.Trigger>
          <Menu
            search="Search countries"
            empty="No countries match."
            className="w-96.25 [&_[role=listbox]]:max-h-[min(17.5rem,var(--available-height))]"
            row={(c) => (
              <span className="flex min-w-0 items-center gap-2 py-0.5">
                <span translate="no" className="w-5 text-caption-1 text-muted">{c.value}</span>
                <span translate="no" className="font-mono">{c.note}</span>
                <span className="truncate">{c.label}</span>
              </span>
            )}
          />
        </Base.Root>
        <input
          {...fieldAria({ id, error, hint, required })}
          ref={input}
          type="tel"
          autoComplete={autoComplete}
          value={phone.text}
          onChange={type}
          disabled={disabled}
          className="min-w-0 flex-1 rounded-md bg-transparent pr-3 pl-2 text-field outline-none disabled:cursor-not-allowed"
        />
      </div>
    </Field>
  );
}
