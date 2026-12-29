import { cx } from "./cx";

/** TINGO's mark and name, 28px tall. `mark`: the symbol alone, 32px, for a collapsed sidebar. Put the link around it. */
export function Logo({ word = "TINGO", mark }: { word?: "TINGO" | "TINGO Admin"; mark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <svg viewBox="0 0 20 20" aria-hidden="true" className={cx("shrink-0", mark ? "size-8" : "size-7")}>
        <rect width="20" height="20" rx="4" className="fill-primary" />
        <circle cx="10" cy="10" r="4.5" className="fill-on-primary" />
      </svg>
      <span className={mark ? "sr-only" : "font-heading text-h5 font-semibold tracking-tight text-heading"}>{word}</span>
    </span>
  );
}
