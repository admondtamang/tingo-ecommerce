# K — Product images (MinIO upload, multiple images, variation images)

Status: **done**
Touches: [api.md](../system/api.md), [web.md](../system/web.md), [catalog](../system/catalog.md)

## Goal
Vendors upload product images through the admin form. Each product can have multiple images (gallery) and each variant (size) can optionally link to one image. Local development uses MinIO; production uses S3 (same SDK, switch by env). Images are served through Next.js `<Image>` with optimization, using a configured `remotePatterns` hostname.

## Decisions
| # | Topic | Decision |
|---|---|---|
| 1 | Storage | MinIO locally, S3 in production. Single Go SDK (`minio-go`). `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_REGION`, `S3_USE_PATH_STYLE` (true for MinIO). |
| 2 | Image path | `products/{product_id}/{uuid}.{ext}` — vendor-agnostic; no personal data in the path. |
| 3 | Allowed types | JPEG, PNG, WebP, AVIF. Max 5 MB per file. Max 10 images per product. |
| 4 | Upload flow | Multipart POST to `/admin/vendors/:vendor/products/:id/images`. Backend validates, uploads to S3, inserts the DB row, returns the new image list. The product must exist first (create → then upload). |
| 5 | Existing `image_url` | Kept on the `products` table as the **primary** image URL. When images are uploaded, the first image's URL becomes `image_url`. Existing `/products/x.jpg` or `https://…` URLs still work. |
| 6 | Variant images | `product_images.id` is optional on `product_variants`. A variant with an image shows that image on the storefront; otherwise the product's primary image. |
| 7 | Vercel Image | Next.js `remotePatterns` in `next.config.ts` with `S3_PUBLIC_URL` env var (the public base URL of the bucket, e.g. `http://localhost:9000/tingo` locally, `https://cdn.tingo.store` in prod). |
| 7b | Serving (changed 2026-12-28) | The bucket stays private and the API serves images at `/api/store/images/…` (`S3_PUBLIC_URL`). Neon buckets made over S3 are always private, and site paths need no `remotePatterns` and survive a domain change. |
| 8 | Ordering | `product_images.position` (0-based). Drag to reorder later; for now the form sends the order. |
| 9 | Delete | DELETE `/admin/vendors/:vendor/products/:id/images/:image_id`. Removes from S3 and DB. If the deleted image was primary, the next image (by position) becomes primary; if none left, `image_url` becomes `''`. Variants pointing to it lose their image. |
| 10 | Body limit | The existing 1 MB body limit is for JSON. The upload route uses Echo's multipart parsing with a 5 MB per-file limit and 50 MB total request limit (`middleware.BodyLimit` override on the route). |

## Design

### Upload sequence
```mermaid
sequenceDiagram
    participant Browser
    participant API
    participant S3
    participant DB

    Browser->>API: POST /admin/vendors/:v/products/:id/images (multipart)
    API->>API: Validate file type, size, count
    API->>S3: PutObject (products/{product_id}/{uuid}.ext)
    S3-->>API: OK
    API->>DB: INSERT product_images, UPDATE products.image_url if position=0
    DB-->>API: rows
    API-->>Browser: 201 [{id, url, position}]
```

### Schema (migration 00012)

```sql
CREATE TABLE product_images (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id uuid NOT NULL REFERENCES products (id) ON DELETE CASCADE,
    url        text NOT NULL,
    s3_key     text NOT NULL,  -- for deletion
    position   integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX product_images_product_idx ON product_images (product_id, position);

-- Variant can optionally point to one image
ALTER TABLE product_variants ADD COLUMN image_id uuid REFERENCES product_images (id) ON DELETE SET NULL;
```

### API

**POST** `/admin/vendors/:vendor/products/:id/images`
- Content-Type: `multipart/form-data`
- Fields: `files` (one or more image files), `positions` (optional JSON array of ints, same length as files)
- Response 201:
```json
{
  "images": [
    {"id": "uuid", "url": "https://…/products/pid/abc.jpg", "position": 0}
  ],
  "image_url": "https://…/products/pid/abc.jpg"
}
```

**DELETE** `/admin/vendors/:vendor/products/:id/images/:image_id`
- Response 200: same shape (remaining images + updated image_url)

**PUT** `/admin/vendors/:vendor/products/:id/images/reorder`
- Body: `{"image_ids": ["id1", "id2", …]}`
- Reorders positions (0-based). First becomes primary.
- Response 200: same shape

**GET** `/admin/vendors/:vendor/products/:id` — `AdminProductForm` gains:
```json
{
  "images": [{"id": "uuid", "url": "…", "position": 0}],
  ...existing fields...
}
```

**PUT** `/admin/vendors/:vendor/products/:id` — `AdminProductInput` gains:
```json
{
  "variants": [{"size": "M", "sku": "KL-M", "stock": 10, "image_id": "uuid-or-null"}]
}
```

**Store endpoints** (`/store/products`, `/store/products/:slug`) gain:
- `ProductSummary.image_url`: still the primary (position 0)
- `ProductDetail.images`: `[{id, url}]` ordered by position
- `ProductDetail.variants[].image_url`: the variant's linked image URL, or null

### Web

**Admin product form** (product-form-view.tsx):
- New "Images" section below "Details":
  - Drop zone / file picker, shows thumbnails of uploaded images
  - Upload on select (immediate, not on form save)
  - Delete button per image
  - First image is primary (shown on cards)
  - Each size row gets an optional image dropdown (from uploaded images)
- Image preview in sidebar uses the first uploaded image (or the existing `image_url` text field as fallback)
- Remove the manual `image_url` text field once images are uploaded (keep it as fallback for products with no uploaded images)

**Storefront product page** (product-purchase.tsx / product page):
- Image gallery: thumbnails on the left/below, main image large
- Clicking a size that has a variant image switches the main image

**Next.js config**:
- Add `remotePatterns` for the S3 public URL (from `NEXT_PUBLIC_S3_URL` env)

### Config (config.go)

```
S3_ENDPOINT       — MinIO: localhost:9000, AWS: s3.amazonaws.com
S3_BUCKET         — tingo
S3_ACCESS_KEY     — MinIO: minioadmin
S3_SECRET_KEY     — MinIO: minioadmin
S3_REGION         — us-east-1
S3_USE_PATH_STYLE — true for MinIO, false for AWS
S3_PUBLIC_URL     — http://localhost:9000/tingo (MinIO) or https://cdn.tingo.store (prod)
```

## Not in scope
- Image cropping/resizing on the server (Next.js Image does optimization)
- Drag-and-drop reorder in the UI (positions sent as an array; drag later)
- Vendor logo/banner upload (same pattern, do in a follow-up)
- Watermarking

## Tests
- Backend: upload valid image (JPEG), reject too large, reject wrong MIME, reject > 10 images, delete image updates primary, variant image_id round-trips
- Web: `tsc --noEmit`, `npm run build`
- Manual: upload images in the form, verify they appear on the storefront product page, verify variant image switching

## Steps
K1 → K2 → K3 → K4 → K5

**K1 — Backend: S3 client, config, migration, upload/delete/reorder endpoints**
- Add `minio-go` dependency
- Config: S3 env vars with validation
- Migration 00012: `product_images` table, `product_variants.image_id`
- `internal/storage` package: `Upload(ctx, key, reader, size, contentType)`, `Delete(ctx, key)`, `PublicURL(key)`
- Upload, delete, reorder handlers on the admin product routes
- Update `loadProductForm` to include images
- Update storefront queries to include images and variant image URLs
- Tests: upload, delete, MIME check, count limit

**K2 — Web: Next.js config, types, API client**
- Add `NEXT_PUBLIC_S3_URL` to `next.config.ts` `remotePatterns`
- Update `types.ts`: add `ProductImage`, update `AdminProductForm`, `ProductDetail`, `AdminVariantForm`, `AdminProductInput`
- Update `api.ts`: `adminApi.uploadImages`, `adminApi.deleteImage`, `adminApi.reorderImages`

**K3 — Web: admin product form image upload**
- Image upload section with thumbnails, delete, position indicator
- Variant image selector dropdown
- Remove `image_url` text field (or keep as fallback)

**K4 — Web: storefront image gallery**
- Product page: gallery view with thumbnails, variant image switching
- Product cards: use primary image

**K5 — Docs update**
- Update `docs/system/api.md`, `docs/system/web.md`
- Mark plan done, update `PLAN.md`

## Docs to update when done
- [x] docs/system/api.md
- [x] docs/system/web.md
- [x] docs/PLAN.md row
