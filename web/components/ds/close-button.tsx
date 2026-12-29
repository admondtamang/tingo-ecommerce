"use client";

import { Button as Base } from "@base-ui/react/button";
import type { ComponentProps } from "react";
import { cx } from "./cx";
import { Add } from "./icons";

/** A round close button: Iconsax's "Add" turned 45°. */
export function CloseButton({ label = "Close", small, className, ...rest }: Omit<ComponentProps<"button">, "ref"> & { label?: string; small?: boolean }) {
  return (
    <Base
      {...rest}
      aria-label={label}
      className={cx("inline-grid shrink-0 place-items-center rounded-full text-icon-default hover:bg-tint-hover cursor-pointer transition-colors duration-150 focus-ring", small ? "size-6" : "size-8", className)}
    >
      <Add className="size-5 rotate-45" aria-hidden="true" />
    </Base>
  );
}
