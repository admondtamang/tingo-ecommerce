"use client";

import { Popover as Base } from "@base-ui/react/popover";
import type { ReactElement, ReactNode } from "react";
import { cx } from "./cx";
import { usePortalContainer } from "./portal";
import { popupMotion } from "./tooltip";

const sizes = { none: "rounded-md max-h-(--available-height) overflow-y-auto", sm: "rounded-md p-1", md: "rounded-md p-4", lg: "rounded-lg p-5" } as const;

/** A little more, next to its trigger (the button passed as `trigger`). Controlled when `open` is given. */
export function Popover({
  trigger, children, size = "md", align = "start", open, onOpenChange, className = "w-72", ...aria
}: {
  trigger: ReactElement;
  children: ReactNode;
  size?: keyof typeof sizes;
  align?: "start" | "center" | "end";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Its width. */
  className?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
}) {
  const container = usePortalContainer();
  return (
    <Base.Root open={open} onOpenChange={onOpenChange}>
      <Base.Trigger render={trigger} />
      <Base.Portal container={container}>
        <Base.Positioner sideOffset={4} align={align} className="z-60 outline-none">
          <Base.Popup {...aria} className={cx("max-w-(--available-width) border border-control bg-surface-raised font-sans text-body-1 text-body shadow-popup outline-none", sizes[size], className, popupMotion)}>
            {children}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
