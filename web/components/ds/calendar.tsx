"use client";

import { useSyncExternalStore } from "react";
import { DayButton, DayPicker, useDayPicker, type DayButtonProps, type MonthCaptionProps } from "react-day-picker";
import { toDate, toIso, type DayRange } from "@/lib/days";
import { IconButton } from "./button";
import { cx } from "./cx";
import { ArrowLeft2, ArrowRight2 } from "./icons";
import { Select } from "./select";

const months = Array.from({ length: 12 }, (_, m) => new Date(2026, m).toLocaleString("en-US", { month: "short" }));

/** The month and the year, each a menu, between the arrows. */
function Header({ calendarMonth: { date } }: MonthCaptionProps) {
  const { goToMonth, previousMonth, nextMonth, dayPickerProps } = useDayPicker();
  const first = dayPickerProps.startMonth!;
  const last = dayPickerProps.endMonth!;
  const year = date.getFullYear();
  const years = Array.from({ length: last.getFullYear() - first.getFullYear() + 1 }, (_, i) => String(first.getFullYear() + i));
  return (
    <div className="flex h-10.5 items-center justify-between">
      <IconButton label="Previous month" tooltip={false} icon={ArrowLeft2} disabled={!previousMonth} onClick={() => previousMonth && goToMonth(previousMonth)} className="[&>svg]:size-5" />
      <div className="flex gap-1">
        <Select
          aria-label="Month"
          value={String(date.getMonth())}
          onChange={(m) => goToMonth(new Date(year, Number(m)))}
          options={months.map((label, m) => ({ value: String(m), label, disabled: new Date(year, m + 1, 0) < first || new Date(year, m) > last }))}
        />
        <Select aria-label="Year" value={String(year)} onChange={(y) => goToMonth(new Date(Number(y), date.getMonth()))} options={years.map((y) => ({ value: y, label: y }))} />
      </div>
      <IconButton label="Next month" tooltip={false} icon={ArrowRight2} disabled={!nextMonth} onClick={() => nextMonth && goToMonth(nextMonth)} className="[&>svg]:size-5" />
      <span role="status" className="sr-only">{date.toLocaleString("en-US", { month: "long", year: "numeric" })}</span>
    </div>
  );
}

function Day({ modifiers: is, ...rest }: DayButtonProps) {
  return (
    <DayButton
      {...rest}
      modifiers={is}
      className={cx(
        "aspect-square w-full max-w-10 rounded-full border focus-ring focus-visible:opacity-100 focus-visible:outline-offset-1",
        is.today ? "border-primary-hover" : "border-transparent",
        is.selected ? "bg-primary-hover text-on-primary" : is.disabled ? "text-muted" : "text-body hover:bg-primary-subtle hover:text-primary-hover",
        (is.outside || is.disabled) && "opacity-50",
        is.disabled ? "cursor-not-allowed" : "cursor-pointer",
      )}
    />
  );
}

type CalendarProps = {
  "aria-label"?: string;
  /** The first and the last day that can be chosen. */
  min?: string;
  max?: string;
  /** Moves focus to the chosen day, or today, when it appears. */
  autoFocus?: boolean;
  className?: string;
} & (
  | { mode?: "single"; value: string; onChange: (day: string) => void }
  /** `day` is the one that was pressed. */
  | { mode: "range"; value: DayRange; onChange: (range: DayRange, day: string) => void }
);

const noChanges = () => () => {};

/**
 * A month of days, always open; weeks start on Sunday. Pressing the chosen day again clears it. In a range the first
 * press is one day; the next ones move its start or its end. It opens at the value: give it a `key` to open it again.
 */
export function Calendar({ min = "", max = "", autoFocus, className, ...props }: CalendarProps) {
  // Today is the visitor's, not that of the server or of the build, so a prerendered page gets the days on arrival.
  const today = toDate(useSyncExternalStore(noChanges, () => toIso(new Date()), () => ""));
  const [before, after] = [toDate(min), toDate(max)];
  const range = props.mode === "range" ? { from: toDate(props.value.from || props.value.to), to: toDate(props.value.to || props.value.from) } : undefined;
  const day = props.mode === "range" ? undefined : toDate(props.value);
  const choice =
    props.mode === "range"
      ? { mode: "range" as const, selected: range, onSelect: (r: { from?: Date; to?: Date } | undefined, pressed: Date) => props.onChange({ from: r?.from ? toIso(r.from) : "", to: r?.to ? toIso(r.to) : "" }, toIso(pressed)) }
      : { mode: "single" as const, selected: day, onSelect: (d: Date | undefined) => props.onChange(d ? toIso(d) : "") };
  return (
    // As high as six weeks, so nothing below moves from month to month.
    <div role="group" aria-label={props["aria-label"] ?? "Calendar"} className={cx("min-h-93.5 w-76 max-w-full p-3 font-sans text-body-1", className)}>
      {today && (
        <DayPicker
          {...choice}
          today={today}
          autoFocus={autoFocus}
          defaultMonth={range?.from ?? day}
          startMonth={before ?? new Date(today.getFullYear() - 100, 0)}
          endMonth={after ?? new Date(today.getFullYear() + 10, 11)}
          disabled={[...(before ? [{ before }] : []), ...(after ? [{ after }] : [])]}
          weekStartsOn={0}
          showOutsideDays
          hideNavigation
          components={{ MonthCaption: Header, DayButton: Day }}
          classNames={{
            month_grid: "mt-3 w-full table-fixed border-collapse",
            weekday: "h-6 p-0 text-caption-1 font-normal text-muted",
            day: "h-11 p-0 text-center",
          }}
        />
      )}
    </div>
  );
}
