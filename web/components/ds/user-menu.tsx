"use client";

import { Popover as Base } from "@base-ui/react/popover";
import Link from "next/link";
import { useRef, useState } from "react";
import { cx } from "./cx";
import { LogoutCurve, More, type Icon } from "./icons";
import { initials } from "./org-switcher";
import { usePortalContainer } from "./portal";
import { Spinner } from "./spinner";
import { ThemeToggle } from "./theme-toggle";
import { popupMotion, Tooltip } from "./tooltip";

const row =
  "flex w-full cursor-pointer items-center gap-2 rounded-sm p-2 text-left text-body transition-colors duration-150 hover:bg-surface-pressed focus-visible:bg-surface-pressed " +
  "focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-focus-ring";

/** Who is signed in, the theme, a few links and Sign out. `rail`: only the avatar, for a collapsed sidebar. */
export function UserMenu({ name, email, role, links, onSignOut, rail = false }: {
  /** Empty when they never gave one: the email stands in. */
  name: string;
  email: string;
  role?: string;
  /** About five at most. */
  links: { href: string; label: string; icon: Icon }[];
  onSignOut: () => Promise<void>;
  rail?: boolean;
}) {
  const container = usePortalContainer();
  const popup = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const who = name || email;

  async function signOut() {
    setLeaving(true);
    await onSignOut();
    setLeaving(false);
  }

  return (
    <Base.Root open={open} onOpenChange={setOpen}>
      <Tooltip content={`Logged in as ${who}`} side="right" delay={0} disabled={!rail || open}>
        <Base.Trigger
          aria-label={`Account menu, ${who}`}
          className={cx(
            "flex h-11 shrink-0 cursor-pointer items-center rounded-full bg-surface-muted text-left font-sans text-body-1 text-heading transition-colors duration-150 hover:bg-surface-pressed aria-expanded:bg-surface-pressed focus-ring",
            rail ? "-mx-0.5 w-11 justify-center" : "w-full gap-2.5 pl-1.5 pr-2.5",
          )}
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-deep text-caption-1 font-semibold text-on-primary-deep" aria-hidden="true">{initials(who)}</span>
          {!rail && (
            <>
              <span className="min-w-0 flex-1 truncate">{who}</span>
              <More className="size-5 shrink-0 rotate-90 text-icon-default" aria-hidden="true" />
            </>
          )}
        </Base.Trigger>
      </Tooltip>
      <Base.Portal container={container}>
        <Base.Positioner side={rail ? "right" : "top"} align={rail ? "end" : "start"} sideOffset={rail ? 12 : 8} className="z-60 outline-none">
          {/* Focus goes to the popup, not to the theme: there its tooltip would open and take the first Escape. */}
          <Base.Popup ref={popup} initialFocus={popup} aria-label="Account" className={cx("w-62.5 rounded-md border border-divider bg-surface-raised p-2 font-sans text-body-1 text-body shadow-popup outline-none", popupMotion)}>
            <div className="mx-2 flex flex-col gap-1 pt-2 pb-3 text-body-2 text-muted wrap-anywhere">
              <p className="text-body-1 font-semibold text-heading">{who}</p>
              {name && <p>{email}</p>}
              {role && <p>{role}</p>}
            </div>
            <div className="flex items-center justify-between border-t border-divider px-2 py-2">
              Theme
              <ThemeToggle compact />
            </div>
            <ul className="border-t border-divider py-2">
              {links.map(({ href, label, icon: I }) => (
                <li key={href}>
                  <Link href={href} onClick={() => setOpen(false)} className={row}>
                    <I className="size-5 shrink-0 text-icon-default" aria-hidden="true" />
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
            <div className="border-t border-divider pt-2">
              <button type="button" onClick={signOut} disabled={leaving} className={row}>
                {leaving ? <Spinner className="m-0.5 size-4" /> : <LogoutCurve className="size-5 shrink-0 text-icon-default" aria-hidden="true" />}
                Sign out
              </button>
            </div>
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
