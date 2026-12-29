"use client";

import { Combobox } from "@base-ui/react/combobox";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "./button";
import { Menu } from "./combobox";
import { cx } from "./cx";
import { tableAction } from "./data-table";
import { fieldBox } from "./field";
import { Add, ArrowDown2, SearchNormal1 } from "./icons";
import { filterTrigger, Select, type Options } from "./select";

/** The rows above a DataTable: the search and `end`, then the filters (children). */
export function TableToolbar({ search, children, onClear, end }: { search?: ReactNode; children?: ReactNode; /** Clears the filters and the search. Pass it only while a filter is set. */ onClear?: () => void; end?: ReactNode }) {
  const filters = useRef<HTMLDivElement>(null);
  return (
    <div className="flex flex-col gap-3 font-sans text-body-1">
      {(search || end) && (
        <div className="flex flex-wrap items-center gap-2.5">
          {search}
          {end && <div className="ml-auto flex flex-wrap items-center gap-2">{end}</div>}
        </div>
      )}
      {(children || onClear) && (
        <div ref={filters} className="flex flex-wrap items-center gap-x-2.5 gap-y-2">
          {children}
          {onClear && (
            <span className="flex items-center gap-2.5">
              <span className="h-5 w-px bg-divider" aria-hidden="true" />
              <Button
                variant="bare"
                className={tableAction}
                onClick={() => {
                  onClear();
                  // This button goes away: the keyboard stays with the filters.
                  filters.current?.querySelector("button")?.focus();
                }}
              >
                Clear filters
              </Button>
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** Search box that updates the list 250 ms after typing stops. */
export function SearchInput({ value, onChange, label, placeholder, className }: { value: string; onChange: (q: string) => void; label: string; placeholder: string; className?: string }) {
  const [text, setText] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  // The URL changed from elsewhere (back button, cleared filters): show it.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- syncing the box with the URL
  useEffect(() => setText(value), [value]);
  useEffect(() => {
    if (text.trim() === value) return;
    const t = setTimeout(() => onChange(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text, value, onChange]);
  return (
    <div className={cx("relative max-w-65 flex-[1_1_12.5rem] max-sm:max-w-none max-sm:basis-full", className)}>
      <SearchNormal1 className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-placeholder" aria-hidden="true" />
      <input
        ref={input}
        type="search"
        aria-label={label}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setText("")}
        placeholder={placeholder}
        maxLength={100}
        className={cx(fieldBox, "h-9 w-full px-8 [&::-webkit-search-cancel-button]:hidden")}
      />
      {text && (
        <Button
          variant="bare"
          aria-label="Clear search"
          onClick={() => {
            setText("");
            input.current?.focus();
          }}
          className="absolute right-1.5 top-1/2 grid size-6 -translate-y-1/2 cursor-pointer place-items-center rounded-full text-icon-default hover:bg-error-subtle hover:text-error focus-ring"
        >
          <Add className="size-4 rotate-45" aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

const ALL = "__all"; // Select has no "" option: that is its "nothing chosen"

/** One filter of a list; "" means all. Shows its name, and once set the value. More than 20 options get a search box in the menu. */
export function FilterSelect({ id, label, value, onChange, options, allLabel }: { id: string; label: string; value: string; onChange: (value: string) => void; options: Options; allLabel: string }) {
  const flat = options.flatMap((o) => ("group" in o ? o.options.map((x) => ({ ...x, note: x.note ?? o.group })) : [o]));
  const chosen = flat.find((o) => o.value === value);
  const text = chosen?.label ?? label;
  const look = {
    id,
    "aria-label": chosen ? `${label}: ${text}` : label,
    className: cx(filterTrigger(!!value), "max-w-60"),
  };
  if (flat.length > 20) {
    const items = [{ value: "", label: allLabel }, ...flat];
    return (
      <Combobox.Root items={items} value={chosen ?? items[0]} onValueChange={(o) => o && onChange(o.value)} isItemEqualToValue={(a, b) => a.value === b.value} autoHighlight>
        <Combobox.Trigger {...look}>
          <span className="min-w-0 truncate">{text}</span>
          <ArrowDown2 className="size-3 shrink-0" aria-hidden="true" />
        </Combobox.Trigger>
        <Menu search={`Search ${label.toLowerCase()}`} className="w-60" />
      </Combobox.Root>
    );
  }
  const { className, ...aria } = look;
  return <Select {...aria} triggerClassName={className} display={text} value={value || ALL} onChange={(v) => onChange(v === ALL ? "" : v)} options={[{ value: ALL, label: allLabel }, ...options]} />;
}
