"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { IconButton } from "./button";
import { DropdownMenu } from "./dropdown-menu";
import { More } from "./icons";

export type Crumb = { href: string; label: string };

/** Which crumbs go into the "…" menu. Tightness 0: the middle ones · 1: all but the first · 2: all of them. */
function hiddenRange(count: number, tightness: number) {
  if (tightness === 2) return [0, count];
  if (tightness === 1 && count > 1) return [1, count];
  return count > 2 ? [1, count - 1] : [0, 0];
}

/**
 * The bar on top of a page: where it is, and its actions (children; small or medium buttons, one primary at most).
 * `current` is the page itself. It is grey here, so the page shows its name again as a title.
 */
export function LayoutHeader({ crumbs = [], current, children }: { crumbs?: Crumb[]; current: ReactNode; children?: ReactNode }) {
  const nav = useRef<HTMLElement>(null);
  const [tightness, setTightness] = useState(0);

  // Loosest first, and one step tighter while it does not fit. An observer reports before the first paint too.
  useLayoutEffect(() => {
    const el = nav.current;
    if (!el || !crumbs.length) return;
    const watch = new ResizeObserver(() => {
      for (const step of [0, 1, 2]) {
        flushSync(() => setTightness(step));
        if (el.scrollWidth <= el.clientWidth) break;
      }
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [crumbs, current]);

  const [from, to] = hiddenRange(crumbs.length, tightness);
  const hidden = crumbs.slice(from, to);
  return (
    <header className="z-10 flex h-15 shrink-0 items-center justify-between gap-4 border-b border-divider bg-surface-raised px-4 font-sans text-body-1 md:sticky md:top-[var(--shell-top,0px)] md:px-5">
      <nav ref={nav} aria-label="Breadcrumb" className="min-w-0 flex-1">
        <ol className="flex items-center whitespace-nowrap text-heading">
          {crumbs.slice(0, from).map(link)}
          {hidden.length > 0 && (
            <li className="flex shrink-0 items-center">
              <DropdownMenu
                label={`Show ${hidden.length} more`}
                align="start"
                items={hidden}
                trigger={<IconButton label={`Show ${hidden.length} more`} icon={More} size="sm" className="-mx-0.5 rounded-sm!" />}
              />
              <Slash />
            </li>
          )}
          {crumbs.slice(to).map(link)}
          <li className={tightness === 2 || !crumbs.length ? "min-w-0" : "shrink-0"}>
            <span aria-current="page" title={typeof current === "string" ? current : undefined} className="block truncate text-placeholder">{current}</span>
          </li>
        </ol>
      </nav>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </header>
  );
}

const Slash = () => <span className="mx-2" aria-hidden="true">/</span>;

function link({ href, label }: Crumb) {
  return (
    <li key={href} className="flex shrink-0 items-center">
      <Link href={href} title={label} className="block max-w-40 truncate rounded-xs hover:text-primary-hover focus-visible:outline-3 focus-visible:outline-focus-ring">{label}</Link>
      <Slash />
    </li>
  );
}
