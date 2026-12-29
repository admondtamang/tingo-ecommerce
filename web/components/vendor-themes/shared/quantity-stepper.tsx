"use client";

import { Button } from "@/components/ds/button";
import { Add, Minus } from "@/components/ds/icons";

export function QuantityStepper({
  value,
  min = 1,
  max,
  onChange,
  disabled,
  size = "md",
  label = "Quantity",
}: {
  value: number;
  min?: number;
  max: number;
  onChange: (next: number) => void;
  disabled?: boolean;
  size?: "sm" | "md";
  label?: string;
}) {
  const h = size === "sm" ? "h-9" : "h-12";
  const btn =
    "grid place-items-center w-9 h-full text-heading hover:bg-surface-muted disabled:opacity-40 disabled:hover:bg-transparent transition-colors duration-[120ms]";
  return (
    <div role="group" aria-label={label} className={`inline-flex items-center rounded-lg border border-control bg-surface-raised overflow-hidden ${h}`}>
      <Button variant="bare" className={btn} aria-label="Decrease quantity" disabled={disabled || value <= min} onClick={() => onChange(value - 1)}>
        <Minus className="size-4" aria-hidden="true" />
      </Button>
      <span className="w-8 text-center font-sans text-label-lg tabular-nums" aria-live="polite">
        {value}
      </span>
      <Button variant="bare" className={btn} aria-label="Increase quantity" disabled={disabled || value >= max} onClick={() => onChange(value + 1)}>
        <Add className="size-4" aria-hidden="true" />
      </Button>
    </div>
  );
}
