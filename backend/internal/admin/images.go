package admin

import (
	"errors"
	"fmt"
	"net/http"

	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/labstack/echo/v4"
)

const maxImagesPerProduct = 10

var allowedMIME = map[string]string{
	"image/jpeg": ".jpg",
	"image/png":  ".png",
	"image/webp": ".webp",
	"image/avif": ".avif",
}

type ImageRef struct {
	ID       uuid.UUID `json:"id"`
	URL      string    `json:"url"`
	Position int32     `json:"position"`
}

type imageListResponse struct {
	Images   []ImageRef `json:"images"`
	ImageURL string     `json:"image_url"`
}

func imageResponse(imgs []db.ProductImage, imageURL string) imageListResponse {
	refs := make([]ImageRef, 0, len(imgs))
	for _, img := range imgs {
		refs = append(refs, ImageRef{ID: img.ID, URL: img.Url, Position: img.Position})
	}
	return imageListResponse{Images: refs, ImageURL: imageURL}
}

func primaryURL(imgs []db.ProductImage) string {
	for _, img := range imgs {
		if img.Position == 0 {
			return img.Url
		}
	}
	if len(imgs) > 0 {
		return imgs[0].Url
	}
	return ""
}

func (h *handler) uploadImages(c echo.Context) error {
	if h.storage == nil {
		return httpx.New(http.StatusServiceUnavailable, "no_storage", "Image upload is not configured.")
	}
	id, err := productID(c)
	if err != nil {
		return err
	}
	ctx := c.Request().Context()
	vendorID := currentVendor(c).ID

	_, err = h.q.GetProductForVendor(ctx, db.GetProductForVendorParams{ID: id, VendorID: vendorID})
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Product not found.")
	}
	if err != nil {
		return err
	}

	form, err := c.MultipartForm()
	if err != nil {
		return httpx.New(http.StatusBadRequest, "bad_form", "Expected multipart form data.")
	}
	files := form.File["files"]
	if len(files) == 0 {
		return httpx.Validation(map[string]string{"files": "Select at least one image."})
	}

	existing, err := h.q.CountImagesByProduct(ctx, id)
	if err != nil {
		return err
	}
	if int(existing)+len(files) > maxImagesPerProduct {
		return httpx.Validation(map[string]string{"files": fmt.Sprintf("A product can have at most %d images.", maxImagesPerProduct)})
	}

	nextPos := int32(existing)
	for _, fh := range files {
		if fh.Size > 5<<20 {
			return httpx.Validation(map[string]string{"files": "Each image must be under 5 MB."})
		}
		ct := fh.Header.Get("Content-Type")
		ext, ok := allowedMIME[ct]
		if !ok {
			return httpx.Validation(map[string]string{"files": "Only JPEG, PNG, WebP and AVIF images are allowed."})
		}

		f, err := fh.Open()
		if err != nil {
			return fmt.Errorf("open upload: %w", err)
		}
		key := fmt.Sprintf("products/%s/%s%s", id, uuid.New(), ext)
		url, err := h.storage.Upload(ctx, key, f, fh.Size, ct)
		f.Close()
		if err != nil {
			return fmt.Errorf("upload: %w", err)
		}

		if _, err := h.q.InsertProductImage(ctx, db.InsertProductImageParams{
			ProductID: id, Url: url, S3Key: key, Position: nextPos,
		}); err != nil {
			return fmt.Errorf("insert image: %w", err)
		}
		nextPos++
	}

	imgs, err := h.q.ListImagesByProduct(ctx, id)
	if err != nil {
		return err
	}
	primary := primaryURL(imgs)
	if err := h.q.SetProductImageURL(ctx, db.SetProductImageURLParams{ID: id, ImageUrl: primary}); err != nil {
		return err
	}
	return c.JSON(http.StatusCreated, imageResponse(imgs, primary))
}

func (h *handler) deleteImage(c echo.Context) error {
	if h.storage == nil {
		return httpx.New(http.StatusServiceUnavailable, "no_storage", "Image upload is not configured.")
	}
	prodID, err := productID(c)
	if err != nil {
		return err
	}
	imgID, err := uuid.Parse(c.Param("image_id"))
	if err != nil {
		return httpx.NotFound("Image not found.")
	}
	ctx := c.Request().Context()
	vendorID := currentVendor(c).ID

	_, err = h.q.GetProductForVendor(ctx, db.GetProductForVendorParams{ID: prodID, VendorID: vendorID})
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Product not found.")
	}
	if err != nil {
		return err
	}

	img, err := h.q.GetProductImage(ctx, db.GetProductImageParams{ID: imgID, ProductID: prodID})
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Image not found.")
	}
	if err != nil {
		return err
	}

	_ = h.storage.Delete(ctx, img.S3Key)
	if _, err := h.q.DeleteProductImage(ctx, db.DeleteProductImageParams{ID: imgID, ProductID: prodID}); err != nil {
		return err
	}

	imgs, err := h.q.ListImagesByProduct(ctx, prodID)
	if err != nil {
		return err
	}
	for i, img := range imgs {
		if img.Position != int32(i) {
			_ = h.q.UpdateProductImagePosition(ctx, db.UpdateProductImagePositionParams{
				ID: img.ID, ProductID: prodID, Position: int32(i),
			})
		}
	}
	imgs, err = h.q.ListImagesByProduct(ctx, prodID)
	if err != nil {
		return err
	}

	primary := primaryURL(imgs)
	if err := h.q.SetProductImageURL(ctx, db.SetProductImageURLParams{ID: prodID, ImageUrl: primary}); err != nil {
		return err
	}
	return c.JSON(http.StatusOK, imageResponse(imgs, primary))
}

func (h *handler) reorderImages(c echo.Context) error {
	prodID, err := productID(c)
	if err != nil {
		return err
	}
	var req struct {
		ImageIDs []uuid.UUID `json:"image_ids"`
	}
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	ctx := c.Request().Context()
	vendorID := currentVendor(c).ID

	_, err = h.q.GetProductForVendor(ctx, db.GetProductForVendorParams{ID: prodID, VendorID: vendorID})
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Product not found.")
	}
	if err != nil {
		return err
	}

	imgs, err := h.q.ListImagesByProduct(ctx, prodID)
	if err != nil {
		return err
	}
	if len(req.ImageIDs) != len(imgs) {
		return httpx.Validation(map[string]string{"image_ids": "List every image exactly once."})
	}
	have := map[uuid.UUID]bool{}
	for _, img := range imgs {
		have[img.ID] = true
	}
	for _, id := range req.ImageIDs {
		if !have[id] {
			return httpx.Validation(map[string]string{"image_ids": "List every image exactly once."})
		}
	}
	for i, id := range req.ImageIDs {
		if err := h.q.UpdateProductImagePosition(ctx, db.UpdateProductImagePositionParams{
			ID: id, ProductID: prodID, Position: int32(i),
		}); err != nil {
			return err
		}
	}

	imgs, err = h.q.ListImagesByProduct(ctx, prodID)
	if err != nil {
		return err
	}
	primary := primaryURL(imgs)
	if err := h.q.SetProductImageURL(ctx, db.SetProductImageURLParams{ID: prodID, ImageUrl: primary}); err != nil {
		return err
	}
	return c.JSON(http.StatusOK, imageResponse(imgs, primary))
}

