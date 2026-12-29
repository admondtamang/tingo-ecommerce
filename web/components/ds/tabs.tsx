"use client";

import { Tabs as Base } from "@base-ui/react/tabs";
import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { cx } from "./cx";

type TabSetProps<V extends string> = {
  /** Names the row. */
  label: string;
  value: V;
  onChange: (value: V) => void;
  tabs: { value: V; label: ReactNode }[];
  /** What the selected tab shows. */
  children: ReactNode;
};

/** Brings the selected tab into view in a row that scrolls sideways. Moves the row, never the page. */
function useSelectedInView(value: string) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = ref.current;
    const tab = row?.querySelector<HTMLElement>("[aria-selected=true], [aria-current=page]");
    if (row && tab) row.scrollLeft = tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
  }, [value]);
  return ref;
}

/** Tabs that change the content below them; `row` and `tab` are the look. Use Tabs or TabPill. */
export function TabSet<V extends string>({ label, value, onChange, tabs, children, row, tab }: TabSetProps<V> & { row: string; tab: string }) {
  const ref = useSelectedInView(value);
  return (
    <Base.Root value={value} onValueChange={(v) => onChange(v as V)} className="flex min-w-0 flex-col gap-4 font-sans">
      <Base.List ref={ref} activateOnFocus aria-label={label} className={cx("relative no-scrollbar max-w-full overflow-x-auto", row)}>
        {tabs.map((t) => (
          <Base.Tab key={t.value} value={t.value} className={cx("shrink-0 cursor-pointer whitespace-nowrap focus-ring-inside", tab)}>
            {t.label}
          </Base.Tab>
        ))}
      </Base.List>
      <Base.Panel value={value} className="min-w-0 focus-ring">
        {children}
      </Base.Panel>
    </Base.Root>
  );
}

const line =
  "relative px-1 pb-4 text-h6 text-body hover:text-primary-hover after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:scale-x-0 after:bg-primary-hover after:transition-transform after:duration-200 motion-reduce:after:transition-none " +
  "focus-visible:rounded-sm data-active:text-primary-hover data-active:after:scale-x-100 aria-[current=page]:text-primary-hover aria-[current=page]:after:scale-x-100";

/** The sections of a page, as underlined tabs. When each one has an address of its own, use LinkTabs. */
export function Tabs<V extends string>(props: TabSetProps<V>) {
  return <TabSet {...props} row="flex gap-6" tab={line} />;
}

/** Tabs whose sections are pages. `value` is the href of the page we are on. */
export function LinkTabs({ label, value, tabs }: { label: string; value: string; tabs: { href: string; label: ReactNode }[] }) {
  const ref = useSelectedInView(value);
  return (
    <nav aria-label={label} className="min-w-0 font-sans">
      <div ref={ref} className="relative no-scrollbar flex gap-6 overflow-x-auto">
        {tabs.map((t) => (
          <Link key={t.href} href={t.href} aria-current={t.href === value ? "page" : undefined} className={cx("shrink-0 whitespace-nowrap focus-ring-inside", line)}>
            {t.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
