"use client";

import Image from "next/image";
import { useState } from "react";
import { isRemote } from "@/lib/format";
import type { ProductImage } from "@/lib/types";
import { Button } from "./ds/button";

export function ProductGallery({ images, fallback, alt }: { images: ProductImage[]; fallback: string; alt: string }) {
  const all = images.length > 0 ? images : [{ id: "fallback", url: fallback }];
  const [active, setActive] = useState(0);
  const src = all[active]?.url ?? fallback;

  return (
    <div className="flex flex-col gap-3">
      <div className="relative aspect-[4/5] overflow-hidden rounded-2xl border border-divider bg-surface-muted">
        <Image src={src} unoptimized={isRemote(src)} alt={alt} fill priority sizes="(min-width: 768px) 640px, 100vw" className="object-cover" />
      </div>
      {all.length > 1 && (
        <div className="flex gap-2 overflow-x-auto p-1" role="list" aria-label="Product images">
          {all.map((img, idx) => (
            <Button
              variant="bare"
              key={img.id}
              onClick={() => setActive(idx)}
              aria-pressed={idx === active}
              aria-label={`Image ${idx + 1}`}
              className={
                "relative size-16 shrink-0 cursor-pointer overflow-hidden rounded-lg border-2 transition-colors duration-150 focus-ring sm:size-20 " +
                (idx === active ? "border-primary" : "border-divider hover:border-control-hover")
              }
            >
              <Image src={img.url} unoptimized={isRemote(img.url)} alt="" fill sizes="80px" className="object-cover" />
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
