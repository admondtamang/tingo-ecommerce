"use client";

import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ds/button";
import { Card } from "@/components/ds/card";
import { TextArea } from "@/components/ds/field";
import { ArrowRight, Danger, Note, Refresh2, ShoppingBag, Sms, Truck } from "@/components/ds/icons";
import { InlineAlert } from "@/components/ds/inline-alert";
import { adminApi } from "@/lib/api";
import { afterRender, apiFailure } from "@/lib/form";
import type { AdminOrderDetail, TimelineEmail, TimelineEntry, VendorOrderStatus } from "@/lib/types";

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
  if (e.kind === "email") return e.state === "not_sent" ? Danger : Sms;
  return { placed: ShoppingBag, status: ArrowRight, tracking: Truck, note: Note }[e.kind];
}

/** What happened to the package, newest first, with the team's private notes. */
export function OrderHistory({ order, queryKey }: { order: AdminOrderDetail; queryKey: readonly string[] }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const onSuccess = (o: AdminOrderDetail) => qc.setQueryData(queryKey, o);
  const addNote = useMutation({
    mutationFn: () => adminApi.addOrderNote(order.vendor_id, order.id, text),
    onSuccess: (o) => {
      onSuccess(o);
      setText("");
    },
    onError: () => afterRender(() => field.current?.focus()),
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
    <Card as="section" className="flex min-w-0 flex-col gap-4 lg:col-start-1">
      <h2 className="text-h6">History</h2>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          addNote.mutate();
        }}
        className="flex flex-col gap-3"
      >
        <TextArea
          ref={field}
          id="note"
          label="Private note"
          rows={2}
          maxLength={NOTE_MAX}
          value={text}
          readOnly={addNote.isPending}
          onChange={setText}
          error={noteError ?? undefined}
          hint="Only your team and TINGO admins see it. A note can't be changed or removed."
        />
        <Button type="submit" variant="secondary" className="self-start" pending={addNote.isPending} disabled={!text.trim()}>
          Add note
        </Button>
      </form>
      {retry.error && <InlineAlert tone="error" live>{apiFailure(retry.error).message}</InlineAlert>}
      <ol className="flex flex-col divide-y divide-divider border-t border-divider">
        {order.timeline.map((e, i) => {
          const Icon = icon(e);
          const failed = e.kind === "email" && e.state === "not_sent";
          return (
            <li key={i} className="flex gap-3 py-3 last:pb-0">
              <Icon className={`size-5 shrink-0 ${failed ? "text-error" : "text-icon-default"}`} aria-hidden="true" />
              <div className="min-w-0 flex-1 wrap-anywhere">
                <p className={`text-heading ${e.kind === "note" ? "whitespace-pre-wrap" : ""}`}>{line(e)}</p>
                <p className="text-muted">
                  {e.kind === "email" && <span className={failed ? "font-semibold text-error" : undefined}>{emailState[e.state]} · </span>}
                  {"by" in e && `${e.by} · `}
                  <time dateTime={e.at}>{timeFmt.format(new Date(e.at))}</time>
                </p>
                {e.kind === "email" && e.error && <p className="mt-1 text-body-2 text-muted">{e.error}</p>}
              </div>
              {failed && (
                <Button variant="secondary" size="sm" icon={Refresh2} disabled={retry.isPending} pending={retry.isPending && retry.variables === e.id} onClick={() => retry.mutate(e.id)}>
                  Send again
                </Button>
              )}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
