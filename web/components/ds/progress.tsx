"use client";

import { Progress as Base } from "@base-ui/react/progress";
import type { ReactNode } from "react";
import { cx } from "./cx";

/** How far something longer than two seconds has come. For a shorter wait use a pending button, for a list its skeleton. */
export function Progress({ label, value, text, error, small }: {
  label: ReactNode;
  /** 0 to 100, or null while the amount is not known. */
  value: number | null;
  /** The value in words, such as "3 of 5 steps". Otherwise "64%", and "Done" at the end. */
  text?: string;
  /** It failed: what to do now. The bar stays where it stopped. */
  error?: string;
  small?: boolean;
}) {
  const said = error ? "Failed" : (text ?? (value === null ? "" : value >= 100 ? "Done" : `${Math.round(value)}%`));
  return (
    <div className="flex min-w-0 flex-col gap-2 font-sans text-body-1">
      <Base.Root value={value} aria-valuetext={said || undefined} className="flex flex-col gap-2">
        <span className="flex justify-between gap-3">
          <Base.Label className="text-subtitle">{label}</Base.Label>
          <Base.Value className="shrink-0 text-muted tabular-nums">{() => said}</Base.Value>
        </span>
        <Base.Track className={cx("overflow-hidden rounded-full bg-surface-neutral", small ? "h-1" : "h-2")}>
          <Base.Indicator
            className={cx(
              "h-full rounded-full transition-[width] duration-200 motion-reduce:transition-none",
              error ? "bg-error" : value === null ? "w-[35%] animate-progress bg-primary motion-reduce:w-full motion-reduce:animate-none motion-reduce:opacity-50" : "bg-success",
            )}
          />
        </Base.Track>
      </Base.Root>
      {error && <p className="text-error">{error}</p>}
    </div>
  );
}
