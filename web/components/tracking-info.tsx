import { ExportSquare } from "@/components/ds/icons";
import { carrierName } from "@/lib/format";
import type { Tracking } from "@/lib/types";

const scanFmt = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });
// A plain date is read as midnight UTC, so it is shown in UTC too: no shift to the day before.
const dayFmt = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

/** What the carrier last said about a package, on the shopper's order page and the vendor's. */
export function TrackingInfo({ tracking: t }: { tracking: Tracking }) {
  const lastScan = [t.location, t.scanned_at && scanFmt.format(new Date(t.scanned_at))].filter(Boolean).join(" · ");
  return (
    <div className="flex flex-col items-start gap-1 font-sans text-body-1 text-muted wrap-anywhere">
      <p>
        {carrierName[t.carrier]} <span className="tabular-nums">{t.number}</span>
      </p>
      <p className="text-heading">{t.status || `${carrierName[t.carrier]} has no scans for this package yet.`}</p>
      {lastScan && <p>Last scan: {lastScan}</p>}
      {t.expected && !t.delivered && <p>Expected {dayFmt.format(new Date(t.expected))}</p>}
      <a href={t.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-xs text-link underline-offset-5 hover:underline focus-ring">
        Track on {new URL(t.url).host.replace(/^www\./, "")}
        <span className="sr-only">, package {t.number}, opens in a new tab</span>
        <ExportSquare className="size-4 shrink-0" aria-hidden="true" />
      </a>
    </div>
  );
}
