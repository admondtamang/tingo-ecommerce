"use client";

import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { useState, type ReactNode } from "react";
import { dayText, presetDays, presetOf, presets, rangeText, toIso, type DayRange, type Preset } from "@/lib/days";
import { Button } from "./button";
import { Calendar } from "./calendar";
import { cx } from "./cx";
import { Field, fieldAria, fieldBox, type FieldChrome } from "./field";
import { ArrowDown2, CalendarIcon } from "./icons";
import { Popover } from "./popover";
import { filterTrigger } from "./select";
import { Tick } from "./tick";

/** Nothing counts until Apply. Clear is there while there is something to clear. */
function Actions({ ready, onApply, onCancel, onClear }: { ready: boolean; onApply: () => void; onCancel: () => void; onClear?: () => void }) {
  return (
    <div className="flex justify-end gap-1 bg-surface-muted px-3 pt-2 pb-3">
      {onClear && <Button variant="tertiary" onClick={onClear} className="mr-auto">Clear</Button>}
      <Button variant="tertiary" onClick={onCancel}>Cancel</Button>
      <Button disabled={!ready} onClick={onApply}>Apply</Button>
    </div>
  );
}

type DateFieldProps = FieldChrome & {
  /** "2026-08-12", or "" for no day, as <input type="date"> has it. */
  value: string;
  onChange: (day: string) => void;
  placeholder?: string;
  disabled?: boolean;
};

/** One day in a form. */
export function DateField({ id, label, required, optional, hint, error, className, value, onChange, placeholder = "Choose a date", disabled }: DateFieldProps) {
  const [open, setOpen] = useState(false);
  const text = dayText(value);
  const done = (day = value) => {
    setOpen(false);
    if (day !== value) onChange(day);
  };
  return (
    <Field id={id} label={label} required={required} optional={optional} hint={hint} error={error} className={className} disabled={disabled}>
      <Popover
        size="none"
        className="w-76.5"
        aria-labelledby={`${id}-label`}
        open={open}
        onOpenChange={setOpen}
        trigger={
          <button type="button" {...fieldAria({ id, error, hint, required })} aria-labelledby={`${id}-label ${id}`} disabled={disabled} className={cx(fieldBox, "flex h-9 w-full cursor-pointer items-center justify-between gap-2 px-3 text-left")}>
            <span className={cx("truncate", !text && "text-placeholder")}>{text || placeholder}</span>
            <CalendarIcon className="size-5 shrink-0 text-icon-default" aria-hidden="true" />
          </button>
        }
      >
        <DayPanel value={value} clearable={!required} onDone={done} />
      </Popover>
    </Field>
  );
}

function DayPanel({ value, clearable, onDone }: { value: string; clearable: boolean; onDone: (day?: string) => void }) {
  const [day, setDay] = useState(value);
  return (
    <>
      <Calendar value={day} onChange={setDay} autoFocus />
      <Actions ready={!!day || (clearable && !!value)} onApply={() => onDone(day)} onCancel={() => onDone()} onClear={clearable && value ? () => onDone("") : undefined} />
    </>
  );
}

const periods = { ...presets, day: "Single day", custom: "Custom range" } as const;
type Period = keyof typeof periods;
const isPreset = (p: Period): p is Preset => p in presets;
const nothing: DayRange = { from: "", to: "" };

/** A filter above a table: a period with a name, one day, or any range. "" means no limit on that side. */
export function DateRangeFilter({ label, from, to, onChange }: { label: string } & DayRange & { onChange: (range: DayRange) => void }) {
  const [open, setOpen] = useState(false);
  const text = rangeText({ from, to });
  const done = (range?: DayRange) => {
    setOpen(false);
    if (range && (range.from !== from || range.to !== to)) onChange(range);
  };
  return (
    <Popover
      size="none"
      className="w-131"
      aria-label={label}
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button
          type="button"
          aria-label={text ? `${label}: ${text}` : label}
          className={filterTrigger(!!text)}
        >
          {text || label}
          <ArrowDown2 className="size-3 shrink-0" aria-hidden="true" />
        </button>
      }
    >
      <RangePanel value={{ from, to }} onDone={done} />
    </Popover>
  );
}

function RangePanel({ value, onDone }: { value: DayRange; onDone: (range?: DayRange) => void }) {
  const isSet = !!(value.from || value.to);
  const [range, setRange] = useState(isSet ? value : presetDays("today"));
  const [period, setPeriod] = useState<Period>(presetOf(range) ?? (range.from === range.to ? "day" : "custom"));
  const [picks, setPicks] = useState(0); // a picked period opens the calendar again, at its first day
  const pick = (p: Period) => {
    setPeriod(p);
    setRange(isPreset(p) ? presetDays(p) : p === "day" ? { from: toIso(new Date()), to: toIso(new Date()) } : nothing);
    setPicks(picks + 1);
  };
  const press = (next: DayRange, day: string) => {
    setRange(isPreset(period) ? { from: day, to: day } : next); // a preset is not a start to extend
    if (isPreset(period)) setPeriod("custom");
  };
  const calendar: ReactNode =
    period === "day" ? (
      <Calendar key={picks} aria-label={periods.day} className="mx-auto" value={range.from} onChange={(day) => setRange({ from: day, to: day })} />
    ) : (
      <Calendar key={picks} aria-label={periods[period]} className="mx-auto" mode="range" value={range} onChange={press} />
    );
  return (
    <div className="@container">
      <div className="flex @max-[480px]:flex-col">
        <RadioGroup
          aria-label="Period"
          value={period}
          onValueChange={(p) => pick(p as Period)}
          className="flex w-43 shrink-0 flex-col gap-0.5 border-r border-divider px-2 pt-4 pb-2 @max-[480px]:w-auto @max-[480px]:flex-row @max-[480px]:flex-wrap @max-[480px]:border-r-0 @max-[480px]:border-b @max-[480px]:p-3"
        >
          {(Object.keys(periods) as Period[]).map((p) => (
            <Radio.Root
              key={p}
              value={p}
              className="flex cursor-pointer items-center gap-2 rounded-sm px-3 py-1.5 whitespace-nowrap hover:bg-primary-subtle data-checked:bg-primary-subtle focus-ring focus-visible:-outline-offset-1 @max-[480px]:px-2 @max-[480px]:data-checked:font-semibold @max-[480px]:data-checked:text-primary-hover"
            >
              <Radio.Indicator keepMounted className="text-primary-hover data-unchecked:invisible @max-[480px]:hidden">
                <Tick />
              </Radio.Indicator>
              {periods[p]}
            </Radio.Root>
          ))}
        </RadioGroup>
        <div className="flex min-w-0 flex-1 flex-col">
          {calendar}
          <Actions ready={!!range.from || !!range.to} onApply={() => onDone(range)} onCancel={() => onDone()} onClear={isSet ? () => onDone(nothing) : undefined} />
        </div>
      </div>
    </div>
  );
}
