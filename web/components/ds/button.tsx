// No "use client": pages rendered on the server pass icons, which are functions, and those cannot cross into a client component.
import { Button as Base } from "@base-ui/react/button";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cx } from "./cx";
import type { Icon } from "./icons";
import { Spinner } from "./spinner";
import { Tooltip } from "./tooltip";

const variants = {
  primary: "border-transparent bg-primary text-on-primary not-data-disabled:hover:bg-primary-hover focus-visible:bg-primary-hover not-data-disabled:active:bg-primary-pressed",
  secondary:
    "bg-surface-raised border-control text-primary-hover not-data-disabled:hover:bg-primary-subtle not-data-disabled:hover:border-primary-hover " +
    "focus-visible:bg-primary-subtle focus-visible:border-primary-hover not-data-disabled:active:bg-primary-subtle-pressed",
  tertiary: "border-transparent text-primary-hover not-data-disabled:hover:bg-primary-subtle focus-visible:bg-primary-subtle not-data-disabled:active:bg-primary-subtle-pressed",
  neutral: "bg-surface-neutral border-control text-body not-data-disabled:hover:bg-tint-hover focus-visible:bg-tint-hover",
  destructive: "border-transparent bg-error text-on-error not-data-disabled:hover:bg-error-hover focus-visible:bg-error-hover",
  "destructive-soft": "border-transparent bg-error-subtle text-error not-data-disabled:hover:border-error focus-visible:border-error",
} as const;

const sizes = {
  xs: "h-6 text-caption-1 font-normal",
  sm: "h-8 text-body-1 font-semibold",
  md: "h-9 text-body-1 font-semibold",
  lg: "h-10.5 text-button-l font-semibold",
} as const;
const padding = { xs: "px-2", sm: "px-4", md: "px-4", lg: "px-5" } as const;
const iconPadding = { xs: "px-2", sm: "px-3", md: "px-3", lg: "px-4" } as const;
const iconSize = { xs: "size-3.5", sm: "size-4", md: "size-5", lg: "size-5" } as const;

type Look = {
  /** One primary per area, last in its row. `bare` has no look at all: only for vendor themes. */
  variant?: keyof typeof variants | "link" | "bare";
  size?: keyof typeof sizes;
  /** Before the label. */
  icon?: Icon;
  /** After the label. */
  iconEnd?: Icon;
};

function look({ variant = "primary", size = "md", icon, iconEnd }: Look, className?: string) {
  if (variant === "bare") return className;
  if (variant === "link") return cx("inline-flex items-center gap-1 rounded-xs text-link hover:underline underline-offset-5 focus-ring data-disabled:opacity-60", className);
  return cx(
    "relative inline-flex shrink-0 items-center justify-center gap-1 rounded-full border whitespace-nowrap select-none transition-colors duration-150 focus-ring",
    "data-disabled:opacity-60 data-disabled:cursor-not-allowed cursor-pointer",
    variants[variant],
    sizes[size],
    (icon || iconEnd ? iconPadding : padding)[size],
    className,
  );
}

type ButtonProps = Look &
  Omit<ComponentProps<"button">, "ref"> & {
    /** Working on it: a spinner covers the label, the width stays, and clicks do nothing. */
    pending?: boolean;
  };

/** type="button" unless you say otherwise. */
export function Button({ variant, size, icon: Before, iconEnd: After, pending, disabled, className, children, ...rest }: ButtonProps) {
  const icon = iconSize[size ?? "md"];
  const content = (
    <>
      {Before && <Before className={cx("shrink-0", icon)} aria-hidden="true" />}
      {children}
      {After && <After className={cx("shrink-0", icon)} aria-hidden="true" />}
    </>
  );
  return (
    <Base
      {...rest}
      disabled={disabled || pending}
      focusableWhenDisabled={pending}
      aria-busy={pending || undefined}
      className={look({ variant, size, icon: Before, iconEnd: After }, className)}
    >
      {pending && variant !== "bare" ? (
        <>
          <span className="inline-flex items-center gap-1 opacity-0">{content}</span>
          <span className="absolute inset-0 grid place-items-center">
            <Spinner />
          </span>
        </>
      ) : (
        content
      )}
    </Base>
  );
}

/** A link that looks like a button: for going somewhere. */
export function ButtonLink({ variant, size, icon: Before, iconEnd: After, className, children, ...rest }: Look & ComponentProps<typeof Link>) {
  const icon = iconSize[size ?? "md"];
  return (
    <Link {...rest} className={look({ variant, size, icon: Before, iconEnd: After }, className)}>
      {Before && <Before className={cx("shrink-0", icon)} aria-hidden="true" />}
      {children}
      {After && <After className={cx("shrink-0", icon)} aria-hidden="true" />}
    </Link>
  );
}

const iconButtonSizes = { sm: "size-6", md: "size-8", lg: "size-10.5" } as const;
const iconButtonIcons = { sm: "size-4", md: "size-4", lg: "size-5" } as const;

type IconButtonProps = Omit<ComponentProps<"button">, "ref" | "children"> & {
  /** Read out, and shown in the tooltip. */
  label: string;
  icon: Icon;
  size?: keyof typeof iconButtonSizes;
  danger?: boolean;
  /** Off when the label is already next to it. */
  tooltip?: boolean;
  /** A dot or a count on the corner. */
  children?: ReactNode;
};

export function IconButton({ label, icon: I, size = "md", danger, tooltip = true, className, children, ...rest }: IconButtonProps) {
  const button = (
    <Base
      {...rest}
      aria-label={label}
      className={cx(
        "relative inline-grid shrink-0 place-items-center rounded-full cursor-pointer transition-colors duration-150 focus-ring data-disabled:opacity-60 data-disabled:cursor-not-allowed",
        danger ? "text-error not-data-disabled:hover:bg-error-subtle" : "text-icon-default not-data-disabled:hover:bg-tint-hover aria-expanded:bg-tint-hover",
        iconButtonSizes[size],
        className,
      )}
    >
      <I className={iconButtonIcons[size]} aria-hidden="true" />
      {children}
    </Base>
  );
  return tooltip ? <Tooltip content={label}>{button}</Tooltip> : button;
}

/** An icon button that goes somewhere, such as "Edit" in a table row. */
export function IconLink({ label, icon: I, ...rest }: Omit<ComponentProps<typeof Link>, "children" | "className"> & { /** Read out, and shown in the tooltip. */ label: string; icon: Icon }) {
  return (
    <Tooltip content={label}>
      <Link {...rest} aria-label={label} className="inline-grid size-8 shrink-0 place-items-center rounded-full text-icon-default transition-colors duration-150 hover:bg-tint-hover focus-ring">
        <I className="size-4" aria-hidden="true" />
      </Link>
    </Tooltip>
  );
}
