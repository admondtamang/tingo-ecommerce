"use client";

import { useEffect, useEffectEvent, useRef } from "react";
import type { More } from "@/lib/use-load-more";
import { Button, ButtonLink } from "./ds/button";
import { cx } from "./ds/cx";
import { Spinner } from "./ds/spinner";

/**
 * Under a list that grows (useLoadMore): loads the next rows shortly before the end is on screen, says how far
 * it got, and has "Show more" for when it pauses. With `href` that is a real link: search engines follow it, and it
 * opens in a new tab.
 */
export function LoadMore({ more, noun, href, className }: { more: More; /** What the list holds, such as "products". */ noun: string; /** The address of a page. */ href?: (page: number) => string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const near = useEffectEvent(() => more.next(true));
  const watch = more.byItself && !more.done;
  useEffect(() => {
    if (!watch) return;
    const seen = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && near(), { rootMargin: "0px 0px 800px" });
    seen.observe(ref.current!);
    return () => seen.disconnect();
  }, [watch, more.page]);

  if (more.single) return null;
  const failed = more.status === "failed";
  const label = failed ? "Try again" : "Show more";
  return (
    <div ref={ref} className={cx("flex min-h-20 flex-col items-center justify-center gap-3 font-sans text-body-1", className)}>
      <p role="status" className={cx("flex items-center gap-2 tabular-nums", failed ? "text-error" : "text-muted")}>
        {more.status === "loading" && <Spinner />}
        {failed ? `More ${noun} didn’t load.` : more.done ? `No more ${noun}` : `${more.shown} of ${more.total} ${noun}`}
      </p>
      {!more.done &&
        (href ? (
          <ButtonLink
            href={href(more.page + 1)}
            prefetch={false}
            variant="secondary"
            onNavigate={(e) => {
              e.preventDefault();
              more.next(false);
            }}
          >
            {label}
          </ButtonLink>
        ) : (
          <Button variant="secondary" onClick={() => more.next(false)}>
            {label}
          </Button>
        ))}
    </div>
  );
}

/** Above a list whose address starts at a later page, such as a "Show more" link opened in a new tab. */
export function FromStart({ page, href }: { page: number; href: (page: number) => string }) {
  if (page === 1) return null;
  return (
    <ButtonLink href={href(1)} variant="tertiary" size="sm" className="self-center">
      Start at the beginning
    </ButtonLink>
  );
}
