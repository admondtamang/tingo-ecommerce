"use client";

import { Dialog as Base } from "@base-ui/react/dialog";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { Button } from "./button";
import { CloseButton } from "./close-button";
import { cx } from "./cx";
import { Danger, InfoCircle, Trash, type Icon } from "./icons";
import { usePortalContainer } from "./portal";

export const backdrop = "fixed inset-0 z-50 bg-overlay transition-opacity duration-200 data-starting-style:opacity-0 data-ending-style:opacity-0 motion-reduce:transition-none";

const discs = { neutral: "bg-surface-neutral text-heading", error: "bg-error-subtle text-error-strong", warning: "bg-warning-subtle text-heading", success: "bg-success-subtle text-success-strong" } as const;

type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  icon?: Icon;
  tone?: keyof typeof discs;
  /** Fields or details, between the description and the buttons. */
  children?: ReactNode;
  /** Two at most, the primary one last. */
  actions?: ReactNode;
  /** Up to 640px; 420px unless it holds more than a question. */
  wide?: boolean;
};

/** One short question over the page. To add or edit a record, use SidePanel. */
export function Dialog({ open, onClose, title, description, icon: I, tone = "neutral", children, actions, wide }: DialogProps) {
  const container = usePortalContainer();
  return (
    <Base.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Base.Portal container={container}>
        <Base.Backdrop className={backdrop} />
        <Base.Viewport className="fixed inset-0 z-50 grid place-items-center overflow-y-auto p-4">
          <Base.Popup
            className={cx(
              "relative flex w-full flex-col items-center rounded-lg border border-divider bg-surface-raised px-6 pt-10 pb-7 text-center font-sans text-body-1 text-body shadow-dialog outline-none",
              "transition-[opacity,scale] duration-200 data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 motion-reduce:transition-none",
              wide ? "max-w-160" : "max-w-105",
            )}
          >
            {I && (
              <span className={cx("mb-6 grid size-14 place-items-center rounded-full", discs[tone])}>
                <I className="size-8" aria-hidden="true" />
              </span>
            )}
            <Base.Title className="font-heading text-h5 font-semibold text-heading">{title}</Base.Title>
            {description && <Base.Description render={<div />} className="mt-2.5 text-muted text-balance">{description}</Base.Description>}
            {children && <div className="mt-4 w-full text-left">{children}</div>}
            {actions && <div className="mt-8 flex flex-wrap justify-center gap-1">{actions}</div>}
            <Base.Close render={<CloseButton />} className="absolute right-2 top-2" />
          </Base.Popup>
        </Base.Viewport>
      </Base.Portal>
    </Base.Root>
  );
}

type Question = {
  title: string;
  text?: ReactNode;
  /** Names what happens: "Delete address", not "OK". */
  action: string;
  cancel?: string;
  /** It can't be undone: a red button. */
  destructive?: boolean;
  icon?: Icon;
};

/**
 * Asks before something that is hard to undo: `if (await ask({ title, action })) …`. Render the second value once.
 * Replaces the browser's confirm().
 */
export function useConfirm(): [(q: Question) => Promise<boolean>, ReactNode] {
  const [question, setQuestion] = useState<Question | null>(null);
  const [open, setOpen] = useState(false);
  const answer = useRef<(yes: boolean) => void>(undefined);

  const ask = useCallback((q: Question) => {
    answer.current?.(false);
    setQuestion(q);
    setOpen(true);
    return new Promise<boolean>((resolve) => (answer.current = resolve));
  }, []);

  function close(yes: boolean) {
    answer.current?.(yes);
    answer.current = undefined;
    setOpen(false); // the question stays, so it can fade out
  }

  const icon = question?.icon ?? (question?.destructive ? Trash : question ? Danger : InfoCircle);
  return [
    ask,
    <Dialog
      key="confirm"
      open={open}
      onClose={() => close(false)}
      title={question?.title ?? ""}
      description={question?.text}
      icon={icon}
      tone={question?.destructive ? "error" : "neutral"}
      actions={
        <>
          <Button variant="secondary" onClick={() => close(false)}>{question?.cancel ?? "Cancel"}</Button>
          <Button variant={question?.destructive ? "destructive" : "primary"} onClick={() => close(true)}>{question?.action}</Button>
        </>
      }
    />,
  ];
}
