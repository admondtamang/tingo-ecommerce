/**
 * Calendar days as "2026-08-12", the value of <input type="date"> and of the API's date filters; "" is no day.
 * Everything here uses local dates: a round trip through UTC would move a day for half the world.
 */
export type DayRange = { from: string; to: string };

const two = (n: number) => String(n).padStart(2, "0");

export const toIso = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

/** Undefined for "" and for what is not a day, such as "2026-02-30" typed into the address bar. */
export function toDate(day: string): Date | undefined {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return toIso(date) === day ? date : undefined;
}

const long = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const short = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const monthOnly = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" });

/** "Aug 12, 2026" */
export function dayText(day: string): string {
  const date = toDate(day);
  return date ? long.format(date) : "";
}

/** "Aug 12, 2026", "Aug 9–15, 2026", "Aug 28 – Sep 3, 2026", "Aug 2026"; with one end only, "From …" or "Until …". */
export function rangeText({ from, to }: DayRange): string {
  const a = toDate(from);
  const b = toDate(to);
  if (!a || !b) return a ? `From ${long.format(a)}` : b ? `Until ${long.format(b)}` : "";
  if (from === to) return long.format(a);
  if (from.slice(0, 4) !== to.slice(0, 4)) return `${long.format(a)} – ${long.format(b)}`;
  if (from.slice(0, 7) !== to.slice(0, 7)) return `${short.format(a)} – ${long.format(b)}`;
  const wholeMonth = a.getDate() === 1 && to === toIso(new Date(a.getFullYear(), a.getMonth() + 1, 0));
  return wholeMonth ? monthOnly.format(a) : `${short.format(a)}–${b.getDate()}, ${b.getFullYear()}`;
}

export const presets = { today: "Today", last7: "Last 7 days", last30: "Last 30 days", month: "This month", lastMonth: "Last month" } as const;
export type Preset = keyof typeof presets;

/** The days of a preset. The 7 and 30 days include today. */
export function presetDays(preset: Preset, today = new Date()): DayRange {
  const [y, m, d] = [today.getFullYear(), today.getMonth(), today.getDate()];
  const [from, to] = {
    today: [today, today],
    last7: [new Date(y, m, d - 6), today],
    last30: [new Date(y, m, d - 29), today],
    month: [new Date(y, m, 1), new Date(y, m + 1, 0)],
    lastMonth: [new Date(y, m - 1, 1), new Date(y, m, 0)],
  }[preset];
  return { from: toIso(from), to: toIso(to) };
}

/** Which preset a range is, if any: a list's address keeps only its two days. */
export function presetOf({ from, to }: DayRange, today = new Date()): Preset | undefined {
  return (Object.keys(presets) as Preset[]).find((p) => {
    const days = presetDays(p, today);
    return days.from === from && days.to === to;
  });
}
