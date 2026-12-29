"use client";

import { Menu as Base } from "@base-ui/react/menu";
import { useState } from "react";
import { cx } from "./cx";
import { ArrowDown2 } from "./icons";
import { usePortalContainer } from "./portal";
import { listGroupLabel } from "./select";
import { Tick } from "./tick";
import { popupMotion, Tooltip } from "./tooltip";

export type Org = { id: string; name: string; /** Small, under the name, such as its web address. */ note?: string };

/** "Knit Lab" → "KL", where there is no logo or photo. */
export function initials(name: string) {
  return name.split(/\s+/).map((word) => word[0]).slice(0, 2).join("").toUpperCase();
}

const box = "flex h-10.5 w-full items-center gap-2 overflow-hidden rounded-lg border bg-surface-raised text-left font-sans text-body-1 text-heading";

/**
 * Where someone is working, and the way to another place. Someone with one place sees its name, without a menu.
 * `label` names the menu ("Switch vendor"). `rail`: only the tile, for a collapsed sidebar; the menu opens beside it.
 * shortcut: no search in the menu, add one (as in Combobox) when someone has more than about 20.
 */
export function OrgSwitcher({ label, groups, value, onChange, rail = false }: { label: string; groups: { label: string; orgs: Org[] }[]; value: string; onChange: (id: string) => void; rail?: boolean }) {
  const container = usePortalContainer();
  const [open, setOpen] = useState(false);
  const orgs = groups.flatMap((g) => g.orgs);
  const name = orgs.find((o) => o.id === value)?.name ?? "";
  const now = (
    <>
      <span className={cx("grid h-full shrink-0 place-items-center bg-surface-neutral text-body-2 font-semibold", rail ? "w-full" : "w-10.5")} aria-hidden="true">{initials(name)}</span>
      <span className={rail ? "sr-only" : "min-w-0 flex-1 truncate"}>{name}</span>
    </>
  );
  if (orgs.length < 2) {
    return (
      <Tooltip content={name} side="right" delay={0} disabled={!rail}>
        <div className={cx(box, "border-control", !rail && "pr-2.5")}>{now}</div>
      </Tooltip>
    );
  }
  return (
    <Base.Root open={open} onOpenChange={setOpen} modal={false}>
      <Tooltip content={name} side="right" delay={0} disabled={!rail || open}>
        <Base.Trigger
          openOnHover={rail}
          delay={0}
          aria-label={`${label}, now ${name}`}
          className={cx(box, "group/org cursor-pointer border-control transition-colors duration-150 not-aria-expanded:hover:border-primary hover:bg-primary-subtle aria-expanded:border-focus focus-ring", !rail && "pr-2.5")}
        >
          {now}
          {!rail && <ArrowDown2 className="size-3 shrink-0 text-icon-default transition-transform duration-200 group-aria-expanded/org:rotate-180 motion-reduce:transition-none" aria-hidden="true" />}
        </Base.Trigger>
      </Tooltip>
      <Base.Portal container={container}>
        <Base.Positioner side={rail ? "right" : "bottom"} align="start" sideOffset={rail ? 8 : 5} className="z-60 outline-none">
          <Base.Popup className={cx("w-68 rounded-lg border border-divider bg-surface-raised font-sans text-body-1 shadow-popup outline-none", popupMotion)}>
            <Base.RadioGroup value={value} onValueChange={onChange} className="max-h-[min(21.25rem,var(--available-height))] overflow-y-auto overscroll-contain px-2 py-3">
              <p className="mb-1 px-2 text-body" aria-hidden="true">{label}</p>
              {groups.map((g, i) => (
                <Base.Group key={g.label} className={i ? "mt-2 border-t border-divider pt-1.5" : undefined}>
                  <Base.GroupLabel className={listGroupLabel}>{g.label}</Base.GroupLabel>
                  {g.orgs.map((o) => (
                    <Base.RadioItem key={o.id} value={o.id} closeOnClick className="flex cursor-pointer items-center gap-2 rounded-md p-2 text-heading outline-none select-none data-highlighted:bg-surface-pressed">
                      <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-divider bg-surface-neutral text-body-2 font-semibold" aria-hidden="true">{initials(o.name)}</span>
                      <span className="min-w-0 flex-1 font-semibold">
                        {o.name}
                        {o.note && <span className="block truncate text-caption-1 font-normal text-muted">{o.note}</span>}
                      </span>
                      <Base.RadioItemIndicator className="shrink-0 text-primary-hover">
                        <Tick />
                      </Base.RadioItemIndicator>
                    </Base.RadioItem>
                  ))}
                </Base.Group>
              ))}
            </Base.RadioGroup>
          </Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
