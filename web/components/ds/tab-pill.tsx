"use client";

import type { ComponentProps } from "react";
import { TabSet } from "./tabs";

/** Two to five views of the same content, inside a card or above a section. For the sections of a page use Tabs. */
export function TabPill<V extends string>(props: Omit<ComponentProps<typeof TabSet<V>>, "row" | "tab">) {
  return (
    <TabSet
      {...props}
      row="inline-flex gap-0.5 self-start rounded-full border border-control bg-surface-muted p-[3px]"
      tab={
        "h-8 rounded-full px-3 text-body-1 font-semibold text-muted transition-[background-color,color,box-shadow] duration-150 motion-reduce:transition-none hover:text-heading " +
        // In Dark, surface-raised is darker than the track: the lighter surface-neutral still looks raised.
        "data-active:bg-surface-raised data-active:text-primary-hover data-active:shadow-chip [[data-theme=dark]_&]:data-active:bg-surface-neutral"
      }
    />
  );
}
