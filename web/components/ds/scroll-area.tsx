"use client";

import { ScrollArea as Base } from "@base-ui/react/scroll-area";
import type { ReactNode } from "react";
import { cx } from "./cx";

// The bar, and around it the strip that catches the pointer.
const sizes = {
  sm: "data-[orientation=vertical]:w-1 data-[orientation=horizontal]:h-1 before:-inset-[3px]",
  md: "data-[orientation=vertical]:w-1.5 data-[orientation=horizontal]:h-1.5 before:-inset-0.5",
  lg: "data-[orientation=vertical]:w-2 data-[orientation=horizontal]:h-2 before:-inset-[3px]",
} as const;

const shade = "pointer-events-none absolute inset-0 z-1 rounded-[inherit] opacity-0 transition-opacity duration-150 motion-reduce:transition-none";

/** Part of a page that scrolls, under a thin bar that shows while it is used. Give it a height or a maximum height. */
export function ScrollArea({ label, size = "md", accent, shadows, className, children }: {
  /** What is in it, when no heading says so. */
  label: string;
  /** sm: narrow lists and menus · md: panels, cards, dialogs · lg: whole pages, wide content */
  size?: keyof typeof sizes;
  /** For the one main scrolling list of a page. */
  accent?: boolean;
  /** For content that could look finished at the edge. */
  shadows?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const bar = (orientation: "vertical" | "horizontal") => (
    <Base.Scrollbar
      orientation={orientation}
      className={cx(
        "pointer-events-none z-2 rounded-sm opacity-0 transition-opacity duration-150 before:absolute motion-reduce:transition-none",
        "data-hovering:pointer-events-auto data-hovering:opacity-100 data-scrolling:pointer-events-auto data-scrolling:opacity-100",
        orientation === "vertical" ? "my-2 mr-1 data-has-overflow-x:mb-4" : "mx-1.5 mb-1.5 data-has-overflow-y:mr-4",
        accent && "bg-heading/10",
        sizes[size],
      )}
    >
      <Base.Thumb
        className={cx(
          "rounded-sm data-[orientation=horizontal]:h-full data-[orientation=vertical]:w-full",
          accent ? "bg-primary-hover" : "bg-heading/20 hover:bg-heading/40 active:bg-heading/40",
        )}
      />
    </Base.Scrollbar>
  );
  return (
    <Base.Root className={cx("group/area relative flex min-h-0 min-w-0 flex-col overflow-hidden", className)}>
      <Base.Viewport role="region" aria-label={label} className="min-h-0 flex-1 overscroll-contain rounded-[inherit] focus-ring-inside">
        <Base.Content>{children}</Base.Content>
      </Base.Viewport>
      {shadows && (
        <>
          <span className={cx(shade, "shadow-[inset_0_8px_10px_-8px_var(--edge-shadow)] group-data-overflow-y-start/area:opacity-100")} />
          <span className={cx(shade, "shadow-[inset_0_-8px_10px_-8px_var(--edge-shadow)] group-data-overflow-y-end/area:opacity-100")} />
          <span className={cx(shade, "shadow-[inset_8px_0_8px_-8px_var(--edge-shadow)] group-data-overflow-x-start/area:opacity-100")} />
          <span className={cx(shade, "shadow-[inset_-8px_0_8px_-8px_var(--edge-shadow)] group-data-overflow-x-end/area:opacity-100")} />
        </>
      )}
      {bar("vertical")}
      {bar("horizontal")}
    </Base.Root>
  );
}
