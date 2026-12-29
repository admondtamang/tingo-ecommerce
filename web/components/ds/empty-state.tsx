import type { ReactNode } from "react";
import { cx } from "./cx";
import type { Icon } from "./icons";

const discs = {
  new: "bg-primary-subtle text-primary-hover",
  neutral: "bg-surface-neutral text-body",
  error: "bg-error-subtle text-error-strong",
} as const;

/** Where content would be when there is none: what is missing, why, what to do next. Never while loading. */
export function EmptyState({
  icon: I,
  title,
  children,
  actions,
  tone = "new",
  small,
  as: Title = "h2",
}: {
  icon: Icon;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  /** new: nothing yet · neutral: nothing found, no access, all done · error: could not load */
  tone?: keyof typeof discs;
  small?: boolean;
  as?: "h1" | "h2" | "h3";
}) {
  return (
    <div className={cx("flex flex-col items-center text-center font-sans", small ? "px-4 py-6" : "px-6 py-12")}>
      <span className={cx("grid place-items-center rounded-full", discs[tone], small ? "mb-3 size-10" : "mb-5 size-16")}>
        <I className={small ? "size-5" : "size-7"} aria-hidden="true" />
      </span>
      <Title className={small ? "font-sans text-body-1 font-semibold text-heading" : "font-heading text-h6 text-heading"}>{title}</Title>
      {children && <div className={cx("max-w-90 text-body-3 text-body text-balance", small ? "mt-1" : "mt-2")}>{children}</div>}
      {actions && <div className={cx("flex flex-wrap justify-center gap-2", small ? "mt-3" : "mt-6")}>{actions}</div>}
    </div>
  );
}
