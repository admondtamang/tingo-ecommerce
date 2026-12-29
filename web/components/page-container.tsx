import type { ReactNode } from "react";
import { cx } from "./ds/cx";

/** The width and margins every store page shares, on TINGO and on a vendor's own site. */
export function PageContainer({ className, children }: { className?: string; children: ReactNode }) {
  return <main className={cx("mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 md:px-8 md:py-8", className)}>{children}</main>;
}
