"use client";

import { IconButton } from "@/components/ds/button";
import { Add, Minus } from "@/components/ds/icons";

export function QuantityStepper({
  value,
  min = 1,
  max,
  onChange,
  disabled,
}: {
  value: number;
  min?: number;
  max: number;
  onChange: (next: number) => void;
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label="Quantity" className="inline-flex shrink-0 items-center rounded-full border border-control bg-surface-raised p-px font-sans">
      <IconButton label="Decrease quantity" icon={Minus} tooltip={false} disabled={disabled || value <= min} onClick={() => onChange(value - 1)} />
      <span className="w-8 text-center text-body-1 font-semibold text-heading tabular-nums" aria-live="polite">
        {value}
      </span>
      <IconButton label="Increase quantity" icon={Add} tooltip={false} disabled={disabled || value >= max} onClick={() => onChange(value + 1)} />
    </div>
  );
}
