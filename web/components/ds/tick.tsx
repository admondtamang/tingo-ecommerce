import { cx } from "./cx";

type Props = { className?: string };

/** The tick of Iconsax's TickCircle without its circle, which the set does not have on its own. */
export function Tick({ className }: Props) {
  return <Mark className={className} d="m3.5 12 5.66 5.66L20.5 6.34" />;
}

/** Thicker than an icon, for boxes of 16px. */
export function Dash({ className }: Props) {
  return <Mark className={className} d="M6 12h12" />;
}

function Mark({ d, className }: Props & { d: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cx("shrink-0", className ?? "size-4")}>
      <path d={d} />
    </svg>
  );
}
