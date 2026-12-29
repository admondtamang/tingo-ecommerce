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
    <dl className="flex flex-col gap-2 font-body text-body-md">
      <Row label="Subtotal" value={money(totals.subtotal, totals.currency)} />
      {totals.discount > 0 && (
        <Row label={couponCode ? `Discount (${couponCode})` : "Discount"} value={`−${money(totals.discount, totals.currency)}`} valueClass="text-success" />
      )}
      {areaMissing ? (
        <Row label="Shipping" value="Depends on your area" valueClass="font-body" />
      ) : (
        <Row label="Shipping" value={totals.shipping === 0 ? "Free" : money(totals.shipping, totals.currency)} valueClass={totals.shipping === 0 ? "text-success font-body" : ""} />
      )}
      <div className="mt-1 pt-3 border-t border-outline-variant flex items-baseline justify-between">
        <dt className="font-headline text-title-md font-semibold">{areaMissing ? "Total before delivery" : totalLabel}</dt>
        <dd className="font-mono text-title-lg font-medium tabular-nums">{money(totals.total, totals.currency)}</dd>
      </div>
    </dl>
  );
}

function Row({ label, value, valueClass = "" }: { label: string; value: string; valueClass?: string }) {
  return (
    <div className="flex items-baseline justify-between">
      <dt className="text-on-surface-variant">{label}</dt>
      <dd className={`font-mono tabular-nums ${valueClass}`}>{value}</dd>
    </div>
  );
}
