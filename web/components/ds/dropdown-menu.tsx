"use client";

import { Menu as Base } from "@base-ui/react/menu";
import Link from "next/link";
import type { ReactElement } from "react";
import { IconButton } from "./button";
import { cx } from "./cx";
import { More, type Icon } from "./icons";
import { usePortalContainer } from "./portal";
import { popupMotion } from "./tooltip";

export type MenuAction = { label: string; icon?: Icon; disabled?: boolean } & ({ onSelect: () => void; href?: never } | { href: string; onSelect?: never });

const item = "flex h-8 cursor-pointer items-center gap-2.5 rounded-sm px-3 text-body-1 outline-none select-none data-disabled:cursor-default data-disabled:opacity-50";

/** Actions on one thing. `label` names the ⋯ button ("Actions for Ada"); `danger` items go last, below a line. */
export function DropdownMenu({ label, items, danger = [], trigger, align = "end" }: { label: string; items: MenuAction[]; danger?: MenuAction[]; trigger?: ReactElement; align?: "start" | "end" }) {
  const container = usePortalContainer();
  return (
    <Base.Root>
      <Base.Trigger render={trigger ?? <IconButton label={label} icon={More} tooltip={false} />} />
      <Base.Portal container={container}>
        <Base.Positioner sideOffset={8} align={align} className="z-60 outline-none">
          <Base.Popup className={cx("w-49 rounded-md border border-divider bg-surface-raised px-2 py-3 font-sans shadow-menu outline-none", popupMotion)}>
            {items.map((a) => (
              <Action key={a.label} action={a} className="text-body data-highlighted:bg-surface-pressed" iconClass="text-icon-default" />
            ))}
            {danger.length > 0 && items.length > 0 && <Base.Separator className="mx-3 my-0.5 h-px bg-divider" />}
            {danger.map((a) => (
              <Action key={a.label} action={a} className="text-error data-highlighted:bg-error-subtle" />
            ))}
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}

function Action({ action: { label, icon: I, disabled, href, onSelect }, className, iconClass }: { action: MenuAction; className: string; iconClass?: string }) {
  const content = (
    <>
      {I && <I className={cx("size-5 shrink-0", iconClass)} aria-hidden="true" />}
      {label}
    </>
  );
  if (href && !disabled) {
    return (
      <Base.LinkItem render={<Link href={href} />} closeOnClick className={cx(item, className)}>
        {content}
      </Base.LinkItem>
    );
  }
  return (
    <Base.Item disabled={disabled} onClick={onSelect} className={cx(item, className)}>
      {content}
    </Base.Item>
  );
}
