"use client";

import { Dialog as Base } from "@base-ui/react/dialog";
import Link from "next/link";
import { Fragment, useEffect, useId, useSyncExternalStore, type ReactNode } from "react";
import { IconButton } from "./button";
import { CloseButton } from "./close-button";
import { cx } from "./cx";
import { backdrop } from "./dialog";
import { ArrowLeft2, HamburgerMenu, type Icon } from "./icons";
import { usePortalContainer } from "./portal";
import { Tooltip } from "./tooltip";

export type NavSection = { label?: string; items: { href: string; label: string; icon: Icon }[] };

type NavProps = {
  /** Names the list for screen readers. */
  label: string;
  sections: NavSection[];
  /** The page's address. Its section is selected, on the pages below it too. */
  path: string;
  /** Logo, then OrgSwitcher. `rail`: the sidebar is collapsed, so only their symbols. */
  top: (rail: boolean) => ReactNode;
  /** UserMenu. */
  bottom: (rail: boolean) => ReactNode;
};

const RAIL_KEY = "tingo.sidebar";
const isRail = () => localStorage.getItem(RAIL_KEY) === "rail";

function subscribe(changed: () => void) {
  addEventListener("storage", changed);
  return () => removeEventListener("storage", changed);
}

/** Whether the sidebar is collapsed to its icons. Remembered in this browser. */
export function useRail() {
  return useSyncExternalStore(subscribe, isRail, () => false);
}

function toggleRail() {
  localStorage.setItem(RAIL_KEY, isRail() ? "full" : "rail");
  dispatchEvent(new StorageEvent("storage", { key: RAIL_KEY })); // the browser tells only the other tabs
}

/** The app's sections, beside the page. It collapses from its right edge or with "]". `className`: where it sits and its height. */
export function SidebarNav({ className, ...nav }: NavProps & { className: string }) {
  const id = useId();
  const rail = useRail();
  const action = rail ? "Expand sidebar" : "Collapse sidebar";

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const typing = e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]");
      if (e.key === "]" && !e.metaKey && !e.ctrlKey && !e.altKey && !typing) toggleRail();
    }
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  return (
    <aside
      className={cx(
        "group/side shrink-0 flex-col border-r border-divider bg-surface-raised p-3 font-sans transition-[width] duration-200 ease-out motion-reduce:transition-none",
        rail ? "w-16" : "w-55",
        className,
      )}
    >
      <Content {...nav} id={id} rail={rail} />
      {/* For the pointer only: the round button does the same for everyone else. */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        title={`${action} ( ] )`}
        onClick={toggleRail}
        className={cx(
          "absolute inset-y-0 -right-2 w-3.75 after:absolute after:inset-y-0 after:left-1.5 after:w-0.75 after:bg-control after:opacity-0 after:transition-opacity after:duration-150",
          "hover:after:opacity-100 hover:after:delay-80 motion-reduce:after:transition-none [@media(hover:none)]:hidden",
          rail ? "cursor-e-resize" : "cursor-w-resize",
        )}
      />
      <Tooltip content={`${action} ( ] )`} side="right">
        <button
          type="button"
          aria-label={action}
          aria-expanded={!rail}
          aria-controls={id}
          onClick={toggleRail}
          className={cx(
            "absolute -right-4.5 bottom-16 grid size-9 cursor-pointer place-items-center rounded-full border border-divider bg-surface-raised text-icon-default opacity-0 shadow-menu",
            "transition-[opacity,scale] duration-200 hover:bg-surface-muted active:scale-90 focus-ring motion-reduce:transition-none",
            "group-hover/side:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100",
            // An open OrgSwitcher or UserMenu crosses the border here.
            "group-has-[[aria-haspopup][aria-expanded=true]]/side:invisible",
          )}
        >
          <span className={cx("flex transition-transform duration-200 motion-reduce:transition-none", rail && "rotate-180")} aria-hidden="true">
            <ArrowLeft2 className="-mr-1.25 size-3.5" />
            <ArrowLeft2 className="-ml-1.25 size-3.5" />
          </span>
        </button>
      </Tooltip>
    </aside>
  );
}

/** The same navigation on a phone: a menu button that opens it over the page, from the left. */
export function SidebarPanel({ open, onOpenChange, ...nav }: NavProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const container = usePortalContainer();
  return (
    <Base.Root open={open} onOpenChange={onOpenChange}>
      <Base.Trigger render={<IconButton label="Open menu" icon={HamburgerMenu} size="lg" tooltip={false} />} />
      <Base.Portal container={container}>
        <Base.Backdrop className={backdrop} />
        <Base.Popup
          aria-label={nav.label}
          // Any link in it leads away, in the menus it opens too.
          onClick={(e) => e.target instanceof Element && e.target.closest("a") && onOpenChange(false)}
          className={cx(
            "fixed inset-y-0 left-0 z-50 flex w-70 max-w-[calc(100%-3rem)] flex-col border-r border-divider bg-surface-raised p-3 font-sans shadow-dialog outline-none",
            "transition-transform duration-300 ease-out data-starting-style:-translate-x-full data-ending-style:-translate-x-full motion-reduce:transition-none",
          )}
        >
          <Content {...nav} rail={false} />
          <Base.Close render={<CloseButton />} className="absolute right-3 top-3" />
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  );
}

function Content({ id, label, sections, path, top, bottom, rail }: NavProps & { id?: string; rail: boolean }) {
  return (
    <>
      <div className="flex shrink-0 flex-col gap-4 pb-4">{top(rail)}</div>
      <nav id={id} aria-label={label} className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
        {sections.map((section, i) => (
          <Fragment key={section.label ?? i}>
            {rail ? i > 0 && <hr className="m-2 border-divider" /> : section.label && <p className="px-2.5 pt-2 pb-1 text-caption-1 text-muted">{section.label}</p>}
            <ul aria-label={section.label} className="flex flex-col gap-0.5">
              {section.items.map((item) => (
                <li key={item.href}>
                  <Item {...item} rail={rail} active={path.startsWith(item.href)} />
                </li>
              ))}
            </ul>
          </Fragment>
        ))}
      </nav>
      <div className="shrink-0 pt-2">{bottom(rail)}</div>
    </>
  );
}

function Item({ href, label, icon: I, rail, active }: NavSection["items"][number] & { rail: boolean; active: boolean }) {
  return (
    <Tooltip content={label} side="right" delay={0} disabled={!rail}>
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className={cx(
          "relative flex h-9 items-center gap-2.5 overflow-hidden rounded-md text-body-1 whitespace-nowrap focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus-ring",
          rail ? "justify-center" : "px-2.5",
          active
            ? "bg-primary-subtle font-medium text-primary-hover before:absolute before:inset-y-2 before:left-0 before:w-0.75 before:rounded-r-full before:bg-primary"
            : "text-muted hover:bg-primary-subtle/60 hover:text-heading focus-visible:bg-primary-subtle/60 focus-visible:text-heading",
        )}
      >
        <I className="size-5.5 shrink-0" aria-hidden="true" />
        <span className={rail ? "sr-only" : undefined}>{label}</span>
      </Link>
    </Tooltip>
  );
}
