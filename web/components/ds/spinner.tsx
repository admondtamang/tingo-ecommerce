import { cx } from "./cx";

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cx("inline-block rounded-full border-2 border-current border-r-transparent animate-spin motion-reduce:animate-none", className ?? "size-4")}
    />
  );
}

/** A placeholder bar while content loads. Give it a height, and a width if it is not a full row. */
export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cx("block rounded-sm bg-surface-neutral animate-pulse motion-reduce:animate-none", className ?? "h-4")} />;
}
