"use client";

import Image from "next/image";
import { useState } from "react";
import { Button } from "@/components/ds/button";
import { isRemote } from "@/lib/format";
import type { ProductImage } from "@/lib/types";

export function ProductGallery({ images, fallback, alt }: { images: ProductImage[]; fallback: string; alt: string }) {
  const all = images.length > 0 ? images : [{ id: "fallback", url: fallback }];
  const [active, setActive] = useState(0);
  const src = all[active]?.url ?? fallback;

  return (
    <div className="flex flex-col gap-3">
      <div className="relative aspect-[4/5] rounded-xl overflow-hidden border border-control bg-surface-muted">
        <Image src={src} unoptimized={isRemote(src)} alt={alt} fill priority sizes="(min-width: 768px) 640px, 100vw" className="object-cover" />
      </div>
      {all.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1" role="list" aria-label="Product images">
          {all.map((img, idx) => (
            <Button
              variant="bare"
              key={img.id}
              onClick={() => setActive(idx)}
              aria-pressed={idx === active}
              aria-label={`Image ${idx + 1}`}
              className={
                "relative shrink-0 size-16 sm:size-20 rounded-lg overflow-hidden border-2 transition-colors " +
                (idx === active ? "border-primary" : "border-control hover:border-primary/50")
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
