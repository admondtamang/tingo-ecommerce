import type { CartTotals } from "@/lib/types";
import { money } from "@/lib/format";

/** Totals block shared by cart, checkout and confirmation. Display only. areaMissing: no delivery fee yet (needsDeliveryArea). */
export function TotalsList({
  totals,
  couponCode,
  totalLabel = "Total",
  areaMissing = false,
}: {
  totals: CartTotals;
  couponCode?: string | null;
  totalLabel?: string;
  areaMissing?: boolean;
}) {
  return (
    <dl className="flex flex-col gap-2 font-sans text-body-1">
      <Row label="Subtotal" value={money(totals.subtotal, totals.currency)} />
      {totals.discount > 0 && (
        <Row label={couponCode ? `Discount (${couponCode})` : "Discount"} value={`−${money(totals.discount, totals.currency)}`} good />
      )}
      {areaMissing ? (
        <Row label="Shipping" value="Depends on your area" />
      ) : (
        <Row label="Shipping" value={totals.shipping === 0 ? "Free" : money(totals.shipping, totals.currency)} good={totals.shipping === 0} />
      )}
      <div className="mt-1 flex items-baseline justify-between gap-4 border-t border-divider pt-3 text-heading">
        <dt className="font-semibold">{areaMissing ? "Total before delivery" : totalLabel}</dt>
        <dd className="text-subtitle-3 font-semibold tabular-nums">{money(totals.total, totals.currency)}</dd>
      </div>
    </dl>
  );
}

export function Row({ label, value, good }: { label: string; value: string; good?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className={`tabular-nums ${good ? "text-success-strong" : "text-heading"}`}>{value}</dd>
    </div>
  );
}
