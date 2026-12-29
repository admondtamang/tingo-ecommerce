import { ApiRequestError, errorMessage } from "./api";

export type FieldErrors = Record<string, string>;

/** Splits an API failure into per-field messages and one summary message. */
export function apiFailure(err: unknown): { fields: FieldErrors; message: string } {
  const fields = err instanceof ApiRequestError && err.fields ? err.fields : {};
  const message = Object.keys(fields).length ? "Please fix the highlighted fields." : errorMessage(err);
  return { fields, message };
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

/** Once React has shown the new state. Two frames, because the first can come before it. */
export function afterRender(then: () => void) {
  requestAnimationFrame(() => requestAnimationFrame(then));
}

/** After a save that failed: the first wrong field, in page order. */
export function focusInvalid(form: HTMLFormElement | null) {
  afterRender(() => form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
}
