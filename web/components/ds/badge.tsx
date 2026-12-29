import type { ReactNode } from "react";
import { cx } from "./cx";

const variants = {
  default: "border-transparent bg-surface-inverse text-inverse",
  secondary: "border-transparent bg-surface-neutral text-heading",
  success: "border-transparent bg-success text-on-success",
  "success-outline": "border-success text-success",
  warning: "border-transparent bg-warning text-on-warning",
  destructive: "border-transparent bg-error text-on-error",
  info: "border-transparent bg-info text-on-info font-normal",
  "info-outline": "border-info text-info",
  outline: "border-surface-inverse text-heading",
  deep: "border-transparent bg-primary-deep text-on-primary-deep",
} as const;
const sizes = { sm: "px-2 py-0.5 text-caption-1", md: "px-2.5 py-1 text-caption-1", lg: "px-3 py-1 text-body-1" } as const;

export type BadgeVariant = keyof typeof variants;

/** One or two words. Status colours only for that status, and the words must say it too. */
export function Badge({ variant = "secondary", size = "sm", children }: { variant?: BadgeVariant; size?: keyof typeof sizes; children: ReactNode }) {
  return (
    <span className={cx("inline-flex items-center rounded-full border font-sans whitespace-nowrap", variant !== "info" && "font-semibold", variants[variant], sizes[size])}>
      {children}
    </span>
  );
}
