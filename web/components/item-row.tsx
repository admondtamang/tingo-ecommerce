import Image from "next/image";
import type { ReactNode } from "react";
import { isRemote } from "@/lib/format";

/** One bought product, in the checkout's summary and on the order page. */
export function ItemRow({ image, title, note, price }: { image: string; title: string; note: ReactNode; price: string }) {
  return (
    <li className="flex items-center gap-3">
      <span className="relative size-14 shrink-0 overflow-hidden rounded-lg bg-surface-muted">
        <Image src={image} unoptimized={isRemote(image)} alt="" fill sizes="56px" className="object-cover" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-heading">{title}</span>
        <span className="block text-muted">{note}</span>
      </span>
      <span className="text-heading tabular-nums">{price}</span>
    </li>
  );
}
