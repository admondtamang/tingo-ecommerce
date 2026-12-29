"use client";

import { Select as Base } from "@base-ui/react/select";
import { useRef, useState } from "react";
import { cx } from "./cx";
import { Field, fieldAria, type FieldChrome } from "./field";
import { Add, Clock } from "./icons";
import { usePortalContainer } from "./portal";
import { listItem, listPopup, Select } from "./select";
import { Tick } from "./tick";
import { popupMotion } from "./tooltip";

const two = (n: number) => String(n).padStart(2, "0");
const every30 = Array.from({ length: 48 }, (_, i) => `${two(Math.floor(i / 2))}:${i % 2 ? "30" : "00"}`);

/** Hour (0 to 23) and minute; either can still be empty. `pm` is kept apart, for before there is an hour. */
type Time = { h: number | null; m: number | null; pm: boolean };
const read = (value: string): Time => {
  const [h, m] = /^\d\d:\d\d$/.test(value) ? value.split(":").map(Number) : [null, null];
  return { h, m, pm: h !== null && h >= 12 };
};
const write = ({ h, m }: Time) => (h === null || m === null ? "" : `${two(h)}:${two(m)}`);

const button = "cursor-pointer hover:bg-primary-subtle hover:text-primary-hover aria-expanded:bg-primary-subtle aria-expanded:text-primary-hover focus-ring focus-visible:-outline-offset-1 data-disabled:pointer-events-none";

type TimePickerProps = FieldChrome & {
  /** "09:30" or "18:45", or "" until both parts are filled. */
  value: string;
  onChange: (time: string) => void;
  /** The clock people read it on; the value is the same. */
  hours?: 12 | 24;
  disabled?: boolean;
};

/** Type the digits, step with the arrow keys, or choose from the list. */
export function TimePicker({ id, label, required, optional, hint, error, className, value, onChange, hours = 12, disabled }: TimePickerProps) {
  const [time, setTime] = useState(() => read(value));
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value !== write(time)) setTime(read(value)); // changed from outside, not by us
  }

  const twelve = hours === 12;
  const { h, m, pm } = time;
  const put = (next: Time) => {
    setTime(next);
    if (write(next) !== value) onChange(write(next));
  };
  const putHour = (n: number | null, afternoon = pm) => {
    const hour = n !== null && twelve ? (n % 12) + (afternoon ? 12 : 0) : n;
    put({ h: hour, m, pm: hour === null ? afternoon : hour >= 12 });
  };

  return (
    <Field id={id} label={label} required={required} optional={optional} hint={hint} error={error} className={className} disabled={disabled}>
      <div
        role="group"
        aria-labelledby={`${id}-label`}
        className={cx(
          "flex h-9 w-max items-center rounded-md border pl-2 text-body-1 transition-colors duration-150",
          disabled ? "cursor-not-allowed border-control bg-surface-disabled text-disabled" : cx("bg-surface-raised text-body", error ? "border-error" : "border-control hover:border-control-hover focus-within:border-focus"),
        )}
      >
        <Part label="Hour" n={h !== null && twelve ? h % 12 || 12 : h} min={twelve ? 1 : 0} max={twelve ? 12 : 23} onChange={(n) => putHour(n)} onFull={(hour) => move(hour, 1)} disabled={disabled} {...fieldAria({ id, error, hint, required })} />
        <span aria-hidden="true">:</span>
        <Part label="Minute" n={m} min={0} max={59} onChange={(n) => put({ h, m: n, pm })} disabled={disabled} />
        {twelve && (
          <Select
            aria-label="AM or PM"
            value={pm ? "PM" : "AM"}
            onChange={(half) => putHour(h, half === "PM")}
            options={[{ value: "AM", label: "AM" }, { value: "PM", label: "PM" }]}
            disabled={disabled}
            triggerClassName={cx("ml-0.5 h-6.5 rounded-sm px-1.5 text-field [&_svg]:hidden", button)}
          />
        )}
        {!required && !disabled && (h !== null || m !== null) && (
          <button
            type="button"
            aria-label="Clear time"
            onClick={(e) => {
              put({ h: null, m: null, pm });
              move(e.currentTarget, 0);
            }}
            className="ml-1 grid size-6 cursor-pointer place-items-center rounded-full text-icon-default hover:bg-error-subtle hover:text-error focus-ring focus-visible:-outline-offset-1"
          >
            <Add className="size-5 rotate-45" aria-hidden="true" />
          </button>
        )}
        <TimeList value={write(time)} from={every30[(h ?? 9) * 2 + (m !== null && m >= 30 ? 1 : 0)]} name={twelve ? twelveHours : (t) => t} disabled={disabled} onPick={(t) => put(read(t))} />
      </div>
    </Field>
  );
}

type PartProps = {
  label: string;
  n: number | null;
  min: number;
  max: number;
  onChange: (n: number | null) => void;
  /** No further digit fits. */
  onFull?: (part: HTMLElement) => void;
  disabled?: boolean;
} & Partial<ReturnType<typeof fieldAria>>;

/** The hour or the minute. Two digits fill it, and so does a first digit that can't start a two-digit number, such as 7. */
function Part({ label, n, min, max, onChange, onFull, ...rest }: PartProps) {
  const typed = useRef(""); // the digits typed since it got focus
  const type = (part: HTMLElement, digit: string) => {
    if (Number(typed.current + digit) > max) typed.current = "";
    typed.current += digit;
    const next = Number(typed.current);
    if (next >= min) onChange(next);
    if (typed.current.length < 2 && next * 10 <= max) return;
    typed.current = "";
    onFull?.(part);
  };
  const step = (by: number) => {
    const count = max - min + 1;
    onChange(n === null ? min && max : ((n - min + by + count) % count) + min); // from empty: 12 o'clock, or 0
  };
  const text = n === null ? null : two(n);
  return (
    <input
      {...rest}
      role="spinbutton"
      inputMode="numeric"
      autoComplete="off"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={n ?? undefined}
      aria-valuetext={text ?? "Empty"}
      value={text ?? "--"}
      onFocus={() => {
        typed.current = "";
      }}
      // Phones send no key events for digits, so read what was put in; the text itself is always ours.
      onChange={(e) => {
        const { data, inputType } = e.nativeEvent as InputEvent;
        const digit = data?.match(/\d(?=\D*$)/)?.[0];
        if (digit) type(e.target, digit);
        else if (inputType?.startsWith("delete")) onChange(null);
      }}
      onKeyDown={(e) => {
        const part = e.currentTarget;
        const act = {
          ArrowUp: () => step(1),
          ArrowDown: () => step(-1),
          ArrowLeft: () => move(part, -1),
          ArrowRight: () => move(part, 1),
          Backspace: () => onChange(null),
          Delete: () => onChange(null),
        }[e.key];
        if (!act) return;
        e.preventDefault();
        typed.current = "";
        act();
      }}
      className="size-6.5 rounded-sm bg-transparent text-center text-field tabular-nums caret-transparent outline-none enabled:hover:bg-primary-subtle focus:bg-primary-hover! focus:text-on-primary disabled:cursor-not-allowed"
    />
  );
}

/** Focus to the part before or after this one; 0 is the hour. */
function move(from: HTMLElement, by: number) {
  const parts = [...from.parentElement!.querySelectorAll<HTMLElement>("[role=spinbutton], [role=combobox]")];
  (by ? parts[parts.indexOf(from) + by] : parts[0])?.focus();
}

function twelveHours(time: string) {
  const { h, m } = read(time);
  return `${two(h! % 12 || 12)}:${two(m!)} ${h! < 12 ? "AM" : "PM"}`;
}

/** A time every half hour. It opens at `from`, the one at or before the time in the field; only an exact one has the tick. */
function TimeList({ value, from, name, disabled, onPick }: { value: string; from: string; name: (time: string) => string; disabled?: boolean; onPick: (time: string) => void }) {
  const container = usePortalContainer();
  return (
    <Base.Root value={from} onValueChange={(t) => t && onPick(t)} disabled={disabled}>
      <Base.Trigger aria-label="Choose from a list" className={cx("ml-1 grid h-8.5 w-8 place-items-center rounded-r-md", button)}>
        <Clock className="size-4" aria-hidden="true" />
      </Base.Trigger>
      <Base.Portal container={container}>
        <Base.Positioner sideOffset={5} align="end" alignItemWithTrigger={false} className="z-60 outline-none">
          <Base.Popup className={cx(listPopup, popupMotion)}>
            <Base.List className="max-h-[min(16.25rem,var(--available-height))] overflow-y-auto overscroll-contain p-1 tabular-nums outline-none">
              {every30.map((t) => (
                <Base.Item key={t} value={t} aria-selected={t === value} className={listItem}>
                  <Base.ItemText>{name(t)}</Base.ItemText>
                  {t === value && <Tick className="absolute right-2 size-4 text-primary-hover" />}
                </Base.Item>
              ))}
            </Base.List>
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
