import type { ComponentProps, ReactNode } from "react";
import { cx } from "./cx";

type Props = ComponentProps<"div"> & {
  /** 12px corners and 16px padding instead of 16 and 24. */
  compact?: boolean;
  /** No padding, for rows that reach the edges. */
  flush?: boolean;
  as?: "div" | "section" | "article" | "li" | "aside";
};

/** A border, never a shadow. No card inside a card. */
export function Card({ compact, flush, as = "div", className, ...rest }: Props) {
  const Tag = as as "div"; // they all take the same props
  return (
    <Tag
      {...rest}
      className={cx("border border-divider bg-surface-raised", compact ? "rounded-xl" : "rounded-2xl", !flush && (compact ? "p-4" : "p-6"), className)}
    />
  );
}

/** One key number. */
export function KpiCard({ label, value, note }: { label: ReactNode; value: ReactNode; note?: ReactNode }) {
  return (
    <Card className="flex min-h-37 flex-col justify-between gap-2">
      <p className="text-body-2 text-body">{label}</p>
      <div>
        <p className="font-heading text-h3 text-heading">{value}</p>
        {note && <p className="text-body-2 text-muted">{note}</p>}
      </div>
    </Card>
  );
}
