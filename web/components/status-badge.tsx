import { statusText } from "@/lib/format";
import type { VendorOrderStatus } from "@/lib/types";
import { Badge, type BadgeVariant } from "./ds/badge";

const variants: Record<VendorOrderStatus, BadgeVariant> = { pending: "warning", out_for_delivery: "info", collected: "success", cancelled: "secondary" };

/** Where a package is, in the shopper's words. */
export function StatusBadge({ status }: { status: VendorOrderStatus }) {
  return <Badge variant={variants[status]}>{statusText[status]}</Badge>;
}
