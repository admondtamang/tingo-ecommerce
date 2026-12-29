"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { adminApi } from "@/lib/api";
import { apiFailure } from "@/lib/form";
import { isRemote } from "@/lib/format";
import type { AdminProductImage } from "@/lib/types";
import { Badge } from "../ds/badge";
import { Button, IconButton } from "../ds/button";
import { ArrowLeft2, ArrowRight2, GalleryAdd, Trash } from "../ds/icons";
import { InlineAlert } from "../ds/inline-alert";

const ACCEPT = "image/jpeg,image/png,image/webp,image/avif";
const MAX_FILE_MB = 4;

/** A saved product's photos: upload, put in order, delete. Each change is saved at once, apart from the form's Save. */
export function ProductImages({
  vendorId,
  productId,
  images,
  setImages,
  error,
}: {
  vendorId: string;
  productId: string;
  images: AdminProductImage[];
  setImages: (imgs: AdminProductImage[]) => void;
  /** What the form's Save says about the photos. */
  error?: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function run(op: () => Promise<void>) {
    setFailure(null);
    try {
      await op();
    } catch (err) {
      const f = apiFailure(err);
      setFailure(f.fields.files ?? f.message);
    }
  }

  async function upload(files: File[]) {
    if (!files.length) return;
    const large = files.find((f) => f.size > MAX_FILE_MB * 1024 * 1024);
    if (large) {
      setFailure(`${large.name} exceeds ${MAX_FILE_MB} MB. Choose a smaller file.`);
      return;
    }
    setUploading(true);
    await run(async () => {
      // One request per file: Vercel refuses request bodies over about 4.4 MB.
      for (const f of files) setImages((await adminApi.uploadImages(vendorId, productId, [f])).images);
    });
    setUploading(false);
  }

  const remove = (id: string) => run(async () => setImages((await adminApi.deleteImage(vendorId, productId, id)).images));

  function move(idx: number, dir: -1 | 1) {
    const ids = images.map((i) => i.id);
    [ids[idx], ids[idx + dir]] = [ids[idx + dir], ids[idx]];
    return run(async () => setImages((await adminApi.reorderImages(vendorId, productId, ids)).images));
  }

  const problem = failure ?? error;
  return (
    <>
      {problem && <InlineAlert tone="error" live>{problem}</InlineAlert>}
      {images.length > 0 && (
        <ol className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3">
          {images.map((img, idx) => (
            <li key={img.id} className="flex flex-col gap-1">
              <span className="relative block aspect-square overflow-hidden rounded-lg border border-divider bg-surface-muted">
                <Image src={img.url} unoptimized={isRemote(img.url)} alt={`Image ${idx + 1}`} fill sizes="200px" className="object-cover" />
                {idx === 0 && (
                  <span className="absolute left-2 top-2 flex">
                    <Badge variant="default">Primary</Badge>
                  </span>
                )}
              </span>
              <span className="flex justify-center gap-1">
                <IconButton label={`Move image ${idx + 1} left`} icon={ArrowLeft2} disabled={idx === 0} onClick={() => move(idx, -1)} />
                <IconButton label={`Move image ${idx + 1} right`} icon={ArrowRight2} disabled={idx === images.length - 1} onClick={() => move(idx, 1)} />
                <IconButton label={`Delete image ${idx + 1}`} icon={Trash} danger onClick={() => remove(img.id)} />
              </span>
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {/* eslint-disable-next-line no-restricted-syntax -- only the browser can pick files; the button below opens it */}
        <input
          ref={fileRef}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = ""; // so the same file can be chosen again
            void upload(files);
          }}
        />
        <Button variant="secondary" size="sm" icon={GalleryAdd} pending={uploading} onClick={() => fileRef.current?.click()} aria-describedby="images-hint">
          Upload images
        </Button>
        <p id="images-hint" className="text-muted">JPEG, PNG, WebP or AVIF. Max {MAX_FILE_MB} MB each, up to 10 images.</p>
      </div>
    </>
  );
}
