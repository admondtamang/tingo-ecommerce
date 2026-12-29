// Package catalog serves the storefront catalog (products, categories, vendor pages).
package catalog

import (
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/admondtamang/simple-ecommerce/backend/internal/storage"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/labstack/echo/v4"
)

type handler struct {
	q       *db.Queries
	storage *storage.Client // nil when S3 is not configured
}

// Register mounts the catalog routes under /store.
func Register(g *echo.Group, d app.Deps) {
	h := &handler{q: d.Q, storage: d.Storage}
	g.GET("/categories", h.listCategories)
	g.GET("/products", h.listProductPage)
	g.GET("/products/:slug", h.getProduct)
	g.GET("/vendors", h.listVendorPage)
	g.GET("/vendors/:slug", h.getVendor)
	g.GET("/images/products/:product/:file", h.getImage)
}

// RegisterAPI mounts the catalog for other websites under /v1. Its vendor
// list has no pages: adding them now would break those websites.
func RegisterAPI(g *echo.Group, d app.Deps) {
	h := &handler{q: d.Q, storage: d.Storage}
	g.GET("/categories", h.listCategories)
	g.GET("/products", h.listProductPage)
	g.GET("/products/:slug", h.getProduct)
	g.GET("/vendors", h.listVendors)
}

// getImage serves an uploaded product image, so the bucket can stay private.
func (h *handler) getImage(c echo.Context) error {
	product, err := uuid.Parse(c.Param("product"))
	file := c.Param("file")
	if err != nil || h.storage == nil || strings.ContainsAny(file, `/\`) {
		return httpx.NotFound("Image not found.")
	}
	body, contentType, err := h.storage.Get(c.Request().Context(), "products/"+product.String()+"/"+file)
	if errors.Is(err, storage.ErrNotFound) {
		return httpx.NotFound("Image not found.")
	}
	if err != nil {
		return err
	}
	defer body.Close()
	// Every upload gets a new name, so an image never changes.
	c.Response().Header().Set(echo.HeaderCacheControl, "public, max-age=31536000, immutable")
	return c.Stream(http.StatusOK, contentType, body)
}

// GET /store/categories?vendor=, /v1/categories?vendor=
func (h *handler) listCategories(c echo.Context) error {
	rows, err := h.q.ListStoreCategories(c.Request().Context(), param(c, "vendor"))
	if err != nil {
		return fmt.Errorf("list categories: %w", err)
	}
	slugByID := make(map[uuid.UUID]string, len(rows))
	for _, r := range rows {
		slugByID[r.ID] = r.Slug
	}
	out := make([]Category, 0, len(rows))
	for _, r := range rows {
		cat := Category{ID: r.ID, Name: r.Name, Slug: r.Slug}
		if r.ParentID.Valid {
			if s, ok := slugByID[r.ParentID.UUID]; ok {
				cat.ParentSlug = &s
			}
		}
		out = append(out, cat)
	}
	return c.JSON(http.StatusOK, out)
}

// GET /store/products?vendor=&category=&page=&per_page=&sort=, /v1/products
func (h *handler) listProductPage(c echo.Context) error {
	l, err := httpx.ParseList(c, httpx.ListSpec{Sorts: []string{"created_at", "price"}, DefaultSort: "created_at", PerPage: 50})
	if err != nil {
		return err
	}
	category, vendor := param(c, "category"), param(c, "vendor")
	total, err := h.q.CountStoreProducts(c.Request().Context(), db.CountStoreProductsParams{CategorySlug: category, VendorSlug: vendor})
	if err != nil {
		return fmt.Errorf("count products: %w", err)
	}
	items, err := h.products(c, db.ListStoreProductsParams{
		CategorySlug: category, VendorSlug: vendor, Sort: l.Sort, Lim: l.Limit(), Off: l.Offset(),
	})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, httpx.NewListResponse(l, items, total))
}

func (h *handler) products(c echo.Context, p db.ListStoreProductsParams) ([]ProductSummary, error) {
	rows, err := h.q.ListStoreProducts(c.Request().Context(), p)
	if err != nil {
		return nil, fmt.Errorf("list products: %w", err)
	}
	ids := make([]uuid.UUID, len(rows))
	for i, r := range rows {
		ids[i] = r.ID
	}
	slugs, err := h.categorySlugs(c, ids)
	if err != nil {
		return nil, err
	}
	out := make([]ProductSummary, 0, len(rows))
	for _, r := range rows {
		out = append(out, ProductSummary{
			ID: r.ID, Slug: r.Slug, Title: r.Title, Summary: r.Summary, Color: r.Color, ImageURL: r.ImageUrl,
			Price: r.PriceCents, Currency: r.Currency, CompareAtPrice: r.CompareAtCents,
			Vendor:        VendorRef{ID: r.VendorID, Name: r.VendorName, Slug: r.VendorSlug},
			CategorySlugs: nonNil(slugs[r.ID]),
		})
	}
	return out, nil
}

// categorySlugs loads the category slugs of all given products in one query.
func (h *handler) categorySlugs(c echo.Context, ids []uuid.UUID) (map[uuid.UUID][]string, error) {
	out := make(map[uuid.UUID][]string, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := h.q.ListCategorySlugsForProducts(c.Request().Context(), ids)
	if err != nil {
		return nil, fmt.Errorf("list product category slugs: %w", err)
	}
	for _, r := range rows {
		out[r.ProductID] = append(out[r.ProductID], r.Slug)
	}
	return out, nil
}

func (h *handler) getProduct(c echo.Context) error {
	ctx := c.Request().Context()
	p, err := h.q.GetStoreProductBySlug(ctx, c.Param("slug"))
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Product not found.")
	}
	if err != nil {
		return fmt.Errorf("get product: %w", err)
	}
	cats, err := h.q.ListCategoriesForProduct(ctx, p.ID)
	if err != nil {
		return fmt.Errorf("list product categories: %w", err)
	}
	variants, err := h.q.ListVariantsByProduct(ctx, p.ID)
	if err != nil {
		return fmt.Errorf("list variants: %w", err)
	}
	imgs, err := h.q.ListImagesByProduct(ctx, p.ID)
	if err != nil {
		return fmt.Errorf("list images: %w", err)
	}

	// Build a lookup for variant image URLs.
	imgURL := make(map[uuid.UUID]string, len(imgs))
	for _, img := range imgs {
		imgURL[img.ID] = img.Url
	}

	detail := ProductDetail{
		ProductSummary: ProductSummary{
			ID: p.ID, Slug: p.Slug, Title: p.Title, Summary: p.Summary, Color: p.Color, ImageURL: p.ImageUrl,
			Price: p.PriceCents, Currency: p.VendorCurrency, CompareAtPrice: p.CompareAtCents,
			Vendor:        VendorRef{ID: p.VendorID, Name: p.VendorName, Slug: p.VendorSlug},
			CategorySlugs: make([]string, 0, len(cats)),
		},
		Description: p.Description,
		Categories:  make([]CategoryRef, 0, len(cats)),
		Variants:    make([]Variant, 0, len(variants)),
		Images:      make([]ImageRef, 0, len(imgs)),
		CODEligible: p.CodEligible,
	}
	for _, cat := range cats {
		detail.CategorySlugs = append(detail.CategorySlugs, cat.Slug)
		detail.Categories = append(detail.Categories, CategoryRef{Name: cat.Name, Slug: cat.Slug})
	}
	for _, v := range variants {
		vr := Variant{
			ID: v.ID, Size: v.Size, SKU: v.Sku, InStock: v.Stock > 0, Stock: max(v.Stock, 0),
		}
		if v.ImageID.Valid {
			if u, ok := imgURL[v.ImageID.UUID]; ok {
				vr.ImageURL = &u
			}
		}
		detail.Variants = append(detail.Variants, vr)
	}
	for _, img := range imgs {
		detail.Images = append(detail.Images, ImageRef{ID: img.ID, URL: img.Url})
	}
	return c.JSON(http.StatusOK, detail)
}

// param is an optional query parameter (nil when empty).
func param(c echo.Context, name string) *string {
	if s := strings.TrimSpace(c.QueryParam(name)); s != "" {
		return &s
	}
	return nil
}

// GET /store/vendors?page=&per_page=&sort=
func (h *handler) listVendorPage(c echo.Context) error {
	l, err := httpx.ParseList(c, httpx.ListSpec{Sorts: []string{"name"}, DefaultSort: "name", PerPage: 24})
	if err != nil {
		return err
	}
	total, err := h.q.CountStoreVendors(c.Request().Context())
	if err != nil {
		return fmt.Errorf("count vendors: %w", err)
	}
	limit := l.Limit()
	items, err := h.vendors(c, db.ListStoreVendorsParams{Sort: l.Sort, Lim: &limit, Off: l.Offset()})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, httpx.NewListResponse(l, items, total))
}

// GET /v1/vendors: all of them, by name.
func (h *handler) listVendors(c echo.Context) error {
	out, err := h.vendors(c, db.ListStoreVendorsParams{Sort: "name"})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, out)
}

func (h *handler) vendors(c echo.Context, p db.ListStoreVendorsParams) ([]VendorSummary, error) {
	rows, err := h.q.ListStoreVendors(c.Request().Context(), p)
	if err != nil {
		return nil, fmt.Errorf("list vendors: %w", err)
	}
	out := make([]VendorSummary, 0, len(rows))
	for _, v := range rows {
		out = append(out, VendorSummary{ID: v.ID, Name: v.Name, Slug: v.Slug, Location: v.Location,
			Description: v.Description, LogoURL: v.LogoUrl, ProductCount: v.ProductCount})
	}
	return out, nil
}

// getVendor is a vendor page's head. Inactive vendors are not found.
func (h *handler) getVendor(c echo.Context) error {
	v, err := h.q.GetStoreVendorBySlug(c.Request().Context(), c.Param("slug"))
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Vendor not found.")
	}
	if err != nil {
		return fmt.Errorf("get vendor: %w", err)
	}
	return c.JSON(http.StatusOK, VendorProfile{
		VendorSummary: VendorSummary{ID: v.ID, Name: v.Name, Slug: v.Slug, Location: v.Location,
			Description: v.Description, LogoURL: v.LogoUrl, ProductCount: v.ProductCount},
		BannerURL: v.BannerUrl, DispatchSLA: v.DispatchSla, CODEnabled: v.CodEnabled, Theme: v.Theme, Photos: v.Photos,
	})
}

func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}
