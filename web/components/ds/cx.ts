/** Joins class names. Later names do not override earlier ones: pass layout classes only. */
export function cx(...names: (string | false | null | undefined)[]) {
  return names.filter(Boolean).join(" ");
}
