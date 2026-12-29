"use client";

import type { ReactNode } from "react";
import { CloseButton } from "./close-button";
import { cx } from "./cx";
import { CloseCircle, Danger, InfoCircle, TickCircle } from "./icons";

const tones = {
  info: { icon: InfoCircle, box: "border-info/60 bg-info-subtle", color: "text-info-strong" },
  success: { icon: TickCircle, box: "border-success/60 bg-success-subtle", color: "text-success-strong" },
  warning: { icon: Danger, box: "border-warning/60 bg-warning-subtle", color: "text-warning-strong" },
  error: { icon: CloseCircle, box: "border-error/60 bg-error-subtle", color: "text-error-strong" },
} as const;

/**
 * A message in the page, above what it is about. Actions are `<Button variant="bare" className={alertAction}>`, two at most.
 * `live` when it appears while someone is working: errors are announced at once, the rest politely.
 */
export function InlineAlert({
  tone = "info",
  title,
  children,
  actions,
  onClose,
  live,
  className,
}: {
  tone?: keyof typeof tones;
  title?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  onClose?: () => void;
  live?: boolean;
  className?: string;
}) {
  const { icon: I, box, color } = tones[tone];
  return (
    <div role={live ? (tone === "error" ? "alert" : "status") : undefined} className={cx("flex items-start gap-2 rounded-lg border p-3 font-sans text-body-1 text-body", box, className)}>
      <I className={cx("size-5 shrink-0", color)} aria-hidden="true" />
      <div className="min-w-0 flex-1 leading-5">
        {title && <p className="font-semibold text-heading">{title}</p>}
        {children}
        {actions && <div className="mt-2 flex flex-wrap gap-4">{actions}</div>}
      </div>
      {onClose && <CloseButton small onClick={onClose} className="-m-0.5" />}
    </div>
  );
}

export const alertAction = "rounded-xs font-semibold text-heading underline underline-offset-4 cursor-pointer focus-ring";
