import type { ReactNode } from "react";
import { Card } from "@/components/ds/card";

/** One component on the page; `id` is its name in the design system. */
export function Demo({ id, children }: { id: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex flex-col gap-2">
      <h2 id={`${id}-title`} className="text-h6">{id}</h2>
      <Card className="flex flex-col gap-4">{children}</Card>
    </section>
  );
}

export function Row({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {label && <span className="w-24 text-caption-1 text-muted">{label}</span>}
      {children}
    </div>
  );
}
