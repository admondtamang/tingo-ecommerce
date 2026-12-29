"use client";

import { Accordion as Base } from "@base-ui/react/accordion";
import type { KeyboardEvent, ReactNode } from "react";
import { ArrowRight2 } from "./icons";

export type AccordionItem = {
  id: string;
  title: ReactNode;
  children: ReactNode;
  /** At the end of the row: a Badge, a short value, or why it is disabled. */
  end?: ReactNode;
  disabled?: boolean;
};

/** Up, Down, Home and End move between the titles; Base UI leaves these keys alone. */
function moveFocus(e: KeyboardEvent<HTMLDivElement>) {
  const titles = [...e.currentTarget.querySelectorAll<HTMLElement>("h3 > button:not([data-disabled])")];
  const at = titles.indexOf(e.target as HTMLElement);
  const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: titles.length - 1 }[e.key];
  if (at < 0 || to === undefined) return;
  e.preventDefault();
  titles.at(to % titles.length)?.focus();
}

/** Titles that open to show what most people skip. No box of its own: put it in a Card. `open`: the ids open at first. */
export function Accordion({ items, open, multiple }: { items: AccordionItem[]; open?: string[]; /** For settings and steps. Questions open one at a time. */ multiple?: boolean }) {
  return (
    <Base.Root defaultValue={open} multiple={multiple} onKeyDown={moveFocus} className="font-sans text-body-1">
      {items.map((i) => (
        <Base.Item key={i.id} value={i.id} disabled={i.disabled} className="border-b border-divider last:border-b-0">
          <Base.Header className="font-sans text-body-1">
            <Base.Trigger className="group/title flex w-full cursor-pointer items-center gap-2 rounded-md py-4 text-left font-semibold text-heading focus-ring-inside data-disabled:cursor-not-allowed data-disabled:opacity-50">
              <ArrowRight2 className="size-5 shrink-0 text-icon-default transition-transform duration-200 group-data-panel-open/title:rotate-90 motion-reduce:transition-none" aria-hidden="true" />
              <span className="min-w-0 underline-offset-4 group-not-data-disabled/title:group-hover/title:underline">{i.title}</span>
              {i.end && <span className="ml-auto shrink-0 font-normal">{i.end}</span>}
            </Base.Trigger>
          </Base.Header>
          <Base.Panel className="h-(--accordion-panel-height) overflow-hidden transition-[height] duration-200 data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none">
            <div className="pb-4 pl-7 text-body-3 text-body">{i.children}</div>
          </Base.Panel>
        </Base.Item>
      ))}
    </Base.Root>
  );
}
