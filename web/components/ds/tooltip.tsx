"use client";

import { Tooltip as Base } from "@base-ui/react/tooltip";
import type { ReactElement, ReactNode } from "react";
import { cx } from "./cx";
import { usePortalContainer } from "./portal";

const tones = {
  default: "bg-surface-inverse text-inverse",
  light: "bg-surface-raised text-heading ring-1 ring-divider shadow-popup",
  danger: "bg-error text-on-error",
  success: "bg-success text-on-success",
  warning: "bg-warning text-on-warning",
} as const;

/** The shared motion of tooltips, popovers and menus: fade, from 95%, 8px from the trigger's side. */
export const popupMotion =
  "origin-(--transform-origin) transition-[opacity,scale,translate] duration-200 data-starting-style:opacity-0 data-ending-style:opacity-0 data-starting-style:scale-95 data-ending-style:scale-95 " +
  "data-starting-style:data-[side=bottom]:-translate-y-2 data-starting-style:data-[side=top]:translate-y-2 data-starting-style:data-[side=right]:-translate-x-2 data-starting-style:data-[side=left]:translate-x-2 " +
  "motion-reduce:transition-none";

/** A short label for one control (the child, which must take a ref). It never carries what someone needs to know. */
export function Tooltip({
  content,
  children,
  side = "bottom",
  tone = "default",
  delay = 500,
  disabled,
}: {
  content: ReactNode;
  children: ReactElement;
  side?: "top" | "bottom" | "left" | "right";
  tone?: keyof typeof tones;
  delay?: number;
  /** Off while the label is in view anyway, or while the control's menu is open. */
  disabled?: boolean;
}) {
  const container = usePortalContainer();
  return (
    <Base.Root disabled={disabled}>
      <Base.Trigger render={children} delay={delay} />
      <Base.Portal container={container}>
        <Base.Positioner side={side} sideOffset={side === "right" || side === "left" ? 10 : 6} className="z-60">
          <Base.Popup className={cx("relative max-w-60 rounded-md px-3 py-1.5 font-sans text-body-1 text-balance", tones[tone], popupMotion)}>
            <Base.Arrow className="size-2.5 rotate-45 rounded-xs bg-inherit data-[side=bottom]:-top-1 data-[side=top]:-bottom-1 data-[side=right]:-left-1 data-[side=left]:-right-1" />
            {content}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
