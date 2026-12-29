"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Mail, MailWarning, RotateCw, ShoppingBag, StickyNote, Truck } from "lucide-react";
import { adminApi } from "@/lib/api";
import type { AdminOrderDetail, TimelineEmail, TimelineEntry, VendorOrderStatus } from "@/lib/types";
import { FieldNote, apiFailure } from "../form";
import { Notice, cls } from "../ui";

const NOTE_MAX = 1000; // same as maxNoteLen in Go

const timeFmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

const statusLine: Record<VendorOrderStatus, string> = {
  pending: "Marked pending",
  out_for_delivery: "Marked out for delivery",
  collected: "Cash collected",
  cancelled: "Cancelled, items back in stock",
};

const emailState: Record<TimelineEmail["state"], string> = {
  sending: "Sending…",
  retrying: "Not sent yet. We keep trying.",
  sent: "Sent",
  not_sent: "Not sent",
  superseded: "Not sent: the order changed first",
};

function emailLine(e: TimelineEmail): string {
  if (e.email === "order_confirmation") return "Order confirmation to the customer";
  if (e.email === "vendor_new_order") return "New order email to the vendor";
  return e.status === "cancelled" ? "“Cancelled” email to the customer" : "“On its way” email to the customer";
}

function line(e: TimelineEntry): string {
  switch (e.kind) {
    case "placed":
      return "Order placed";
    case "status":
      return statusLine[e.to];
    case "tracking":
      if (!e.to) return `Tracking number ${e.from} removed`;
      return e.from ? `Tracking number changed to ${e.to}` : `Tracking number ${e.to} added`;
    case "note":
      return e.text;
    case "email":
      return emailLine(e);
  }
}

function icon(e: TimelineEntry) {
  if (e.kind === "email") return e.state === "not_sent" ? MailWarning : Mail;
  return { placed: ShoppingBag, status: ArrowRight, tracking: Truck, note: StickyNote }[e.kind];
}

/** What happened to the package, newest first, with the team's private notes. */
export function OrderHistory({ order, queryKey }: { order: AdminOrderDetail; queryKey: readonly string[] }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const onSuccess = (o: AdminOrderDetail) => qc.setQueryData(queryKey, o);
  const addNote = useMutation({
    mutationFn: () => adminApi.addOrderNote(order.vendor_id, order.id, text),
    onSuccess: (o) => {
      onSuccess(o);
      setText("");
    },
  });
  const retry = useMutation({
    mutationFn: (email: number) => adminApi.retryOrderEmail(order.vendor_id, order.id, email),
    onSuccess,
    // On a refusal, someone else may have sent it again first.
    onError: () => qc.invalidateQueries({ queryKey }),
  });
  const noteFailure = addNote.error ? apiFailure(addNote.error) : null;
  const noteError = noteFailure && (noteFailure.fields.text ?? noteFailure.message);

  return (
    <section className={`${cls.card} min-w-0 p-6 flex flex-col gap-5 lg:col-start-1`}>
      <h2 className="text-title-lg font-semibold">History</h2>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          addNote.mutate();
        }}
        className="flex flex-col items-start gap-3"
      >
        <div className="w-full">
          <label htmlFor="note" className={cls.label}>
            Private note
          </label>
          <textarea
            id="note"
            rows={2}
            maxLength={NOTE_MAX}
            value={text}
            readOnly={addNote.isPending}
            onChange={(e) => setText(e.target.value)}
            aria-invalid={!!noteError}
            aria-describedby={noteError ? "note-err" : "note-hint"}
            className={`${cls.input} h-auto py-3`}
          />
          <FieldNote id="note" error={noteError ?? undefined} hint="Only your team and TINGO admins see it. A note can't be changed or removed." />
        </div>
        <button type="submit" className={cls.btnSecondary} disabled={addNote.isPending || !text.trim()}>
          {addNote.isPending ? "Adding…" : "Add note"}
        </button>
      </form>
      {retry.error && <Notice>{apiFailure(retry.error).message}</Notice>}
      <ol className="flex flex-col">
        {order.timeline.map((e, i) => {
          const Icon = icon(e);
          const failed = e.kind === "email" && e.state === "not_sent";
          return (
            <li key={i} className="flex gap-3 py-3 border-t border-outline-variant font-body text-body-md">
              <Icon className={`mt-0.5 size-[18px] shrink-0 ${failed ? "text-error" : "text-on-surface-variant"}`} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className={`wrap-anywhere ${e.kind === "note" ? "whitespace-pre-wrap" : ""}`}>{line(e)}</p>
                <p className="text-body-sm text-on-surface-variant">
                  {e.kind === "email" && <span className={failed ? "font-semibold text-error" : ""}>{emailState[e.state]} · </span>}
                  {"by" in e && `${e.by} · `}
                  <time dateTime={e.at}>{timeFmt.format(new Date(e.at))}</time>
                </p>
                {e.kind === "email" && e.error && <p className="mt-1 font-mono text-body-sm text-on-surface-variant wrap-anywhere">{e.error}</p>}
              </div>
              {failed && (
                <button type="button" className={`${cls.btnSecondary} shrink-0`} disabled={retry.isPending} onClick={() => retry.mutate(e.id)}>
                  <RotateCw className="size-4" aria-hidden="true" />
                  Send again
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
