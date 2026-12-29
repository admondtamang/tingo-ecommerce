"use client";

import { Dialog as Base } from "@base-ui/react/dialog";
import { useRef, type ReactNode } from "react";
import { Button } from "./button";
import { CloseButton } from "./close-button";
import { cx } from "./cx";
import { backdrop, useConfirm } from "./dialog";
import { usePortalContainer } from "./portal";

/**
 * Add or edit a record without leaving the list. Put a form with id `formId` in it: Save, in the header, submits it.
 * Cancel, Close, Escape and the backdrop all call `onClose`, and ask first when the form is `dirty`.
 */
export function SidePanel({
  open, onClose, title, formId, saveLabel = "Save", pending, saveDisabled, dirty, wide, children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** Without it there is nothing to save, only a Close button. */
  formId?: string;
  saveLabel?: string;
  pending?: boolean;
  saveDisabled?: boolean;
  /** There are changes that closing would lose. */
  dirty?: boolean;
  /** 600px instead of 420px. */
  wide?: boolean;
  children: ReactNode;
}) {
  const container = usePortalContainer();
  const body = useRef<HTMLDivElement>(null);
  const [ask, question] = useConfirm();
  async function close() {
    if (!dirty || (await ask({ title: "Discard your changes?", text: "What you typed here is not saved.", action: "Discard changes", cancel: "Keep editing" }))) onClose();
  }
  return (
    <Base.Root open={open} onOpenChange={(o) => !o && close()}>
      <Base.Portal container={container}>
        <Base.Backdrop className={backdrop} />
        <Base.Popup
          // The first field. On touch the panel itself: the keyboard would cover it.
          initialFocus={(type) => (type === "touch" ? true : (body.current?.querySelector<HTMLElement>("input:enabled:not([type=hidden]):not([aria-hidden]), textarea:enabled, [role=combobox]:enabled") ?? true))}
          className={cx(
            "fixed inset-y-0 right-0 z-50 flex w-[calc(100%-1rem)] flex-col border-l border-divider bg-surface-raised font-sans text-body-1 text-body shadow-dialog outline-none",
            "transition-transform duration-300 ease-out data-starting-style:translate-x-full data-ending-style:translate-x-full motion-reduce:transition-none",
            wide ? "max-w-150" : "max-w-105",
          )}
        >
          <div className="flex min-h-12.5 items-center justify-between gap-2 border-b border-divider px-4 py-2.5">
            <Base.Title className="min-w-0 truncate font-heading text-h6 text-heading">{title}</Base.Title>
            <div className="flex shrink-0 items-center gap-1">
              {formId && (
                <div className="flex items-center gap-1 border-r border-divider pr-2">
                  {/* On phones the title needs the room, and Close does the same. */}
                  <Button variant="tertiary" size="sm" onClick={close} className="max-sm:hidden">Cancel</Button>
                  <Button type="submit" form={formId} size="sm" pending={pending} disabled={saveDisabled}>{saveLabel}</Button>
                </div>
              )}
              <Base.Close render={<CloseButton />} />
            </div>
          </div>
          <div ref={body} className="flex flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-4">{children}</div>
          {question}
        </Base.Popup>
      </Base.Portal>
    </Base.Root>
  );
}
