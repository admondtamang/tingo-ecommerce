package admin

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/labstack/echo/v4"
)

// Catalog editing for org members (owners and staff), one vendor at a time:
// every product read or written belongs to the vendor in the path. Stock edits are applied as deltas so units sold
// while the form was open are never overwritten; other fields use optimistic
// locking on updated_at.

const (
	ProductDraft    = "draft"
	ProductActive   = "active"
	ProductArchived = "archived"

	maxVariants   = 20
	maxStock      = 100_000
	maxPriceCents = 100_000_000 // $1,000,000 or Rs 1,000,000
	maxWeightG    = 1_000_000   // 1,000 kg
	maxDimMM      = 5_000       // 5 m
)

var skuPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`)

// ── Shapes (web/lib/types.ts AdminProductForm / AdminProductInput) ───

type VariantForm struct {
	Size     string     `json:"size"`
	SKU      string     `json:"sku"`
	Stock    int32      `json:"stock"`
	Position int32      `json:"position"`
	ImageID  *uuid.UUID `json:"image_id"`
}

type ProductForm struct {
	ID             uuid.UUID     `json:"id"`
	Slug           string        `json:"slug"`
	VendorID       uuid.UUID     `json:"vendor_id"`
	Title          string        `json:"title"`
	Summary        string        `json:"summary"`
	Description    string        `json:"description"`
	Color          string        `json:"color"`
	ImageURL       string        `json:"image_url"`
	Status         string        `json:"status"`
	Currency       string        `json:"currency"` // what the price was typed in; the vendor's, unless hidden by a switch
	PriceCents     int64         `json:"price_cents"`
	CompareAtCents *int64        `json:"compare_at_cents"`
	CategoryIDs    []uuid.UUID   `json:"category_ids"`
	Variants       []VariantForm `json:"variants"`
	Images         []ImageRef    `json:"images"`
	UpdatedAt      time.Time     `json:"updated_at"`
	Shipping
}

// Shipping is the optional shipping section of the product form, stored in
// grams and millimetres. The units only remember what the vendor typed in.
type Shipping struct {
	WeightG      *int32 `json:"weight_g"`
	LengthMM     *int32 `json:"length_mm"`
	WidthMM      *int32 `json:"width_mm"`
	HeightMM     *int32 `json:"height_mm"`
	WeightUnit   string `json:"weight_unit"` // oz | kg
	DimUnit      string `json:"dim_unit"`    // mm | cm
	FreeShipping bool   `json:"free_shipping"`
}

func (s *Shipping) validate(f map[string]string) {
	if s.WeightUnit == "" {
		s.WeightUnit = "oz"
	}
	if s.DimUnit == "" {
		s.DimUnit = "mm"
	}
	if s.WeightUnit != "oz" && s.WeightUnit != "kg" {
		f["weight_unit"] = "Choose oz or kg."
	}
	if s.DimUnit != "mm" && s.DimUnit != "cm" {
		f["dim_unit"] = "Choose mm or cm."
	}
	if s.WeightG != nil && (*s.WeightG <= 0 || *s.WeightG > maxWeightG) {
		f["weight_g"] = "Enter a weight above 0 and up to 1,000 kg."
	}
	dims := map[string]*int32{"length_mm": s.LengthMM, "width_mm": s.WidthMM, "height_mm": s.HeightMM}
	set := 0
	for k, v := range dims {
		if v == nil {
			continue
		}
		set++
		if *v <= 0 || *v > maxDimMM {
			f[k] = "Enter a size above 0 and up to 5 m."
		}
	}
	if set != 0 && set != 3 {
		for k, v := range dims {
			if v == nil {
				f[k] = "Enter length, width and height, or leave all three empty."
			}
		}
	}
}

type variantInput struct {
	Size  string `json:"size"`
	SKU   string `json:"sku"`
	Stock int32  `json:"stock"`
	// StockWas is the stock the form showed for an existing size; the change
	// (Stock - StockWas) is what gets applied. Omitted for new sizes.
	StockWas *int32     `json:"stock_was"`
	ImageID  *uuid.UUID `json:"image_id"`
}

type productInput struct {
	Title          string         `json:"title"`
	Summary        string         `json:"summary"`
	Description    string         `json:"description"`
	Color          string         `json:"color"`
	ImageURL       string         `json:"image_url"`
	Status         string         `json:"status"`
	Currency       string         `json:"currency"` // optional: what the price was typed in
	PriceCents     int64          `json:"price_cents"`
	CompareAtCents *int64         `json:"compare_at_cents"`
	CategoryIDs    []uuid.UUID    `json:"category_ids"`
	Variants       []variantInput `json:"variants"`
	// UpdatedAt (updates only) is the product's updated_at when the form was loaded.
	UpdatedAt *time.Time `json:"updated_at"`
	Shipping
}

func (in *productInput) normalize() {
	in.Title = strings.TrimSpace(in.Title)
	in.Summary = strings.TrimSpace(in.Summary)
	in.Description = strings.TrimSpace(in.Description)
	in.Color = strings.TrimSpace(in.Color)
	in.ImageURL = strings.TrimSpace(in.ImageURL)
	in.Status = strings.TrimSpace(in.Status)
	for i := range in.Variants {
		in.Variants[i].Size = strings.TrimSpace(in.Variants[i].Size)
		in.Variants[i].SKU = strings.ToUpper(strings.TrimSpace(in.Variants[i].SKU))
	}
}

func tooLong(s string, max int) bool { return utf8.RuneCountInString(s) > max }

// validImageURL accepts a site path ("/products/x.jpg") or an https URL.
func validImageURL(s string) bool {
	if strings.HasPrefix(s, "/") {
		return !strings.HasPrefix(s, "//") && !strings.ContainsAny(s, " \\")
	}
	u, err := url.Parse(s)
	return err == nil && u.Scheme == "https" && u.Host != "" && u.User == nil
}

// validate checks everything that needs no database. Field keys match the
// form: variants.<i>.<field> for a size row.
func (in *productInput) validate(currency string) map[string]string {
	f := map[string]string{}
	switch {
	case in.Title == "":
		f["title"] = "Enter a title."
	case tooLong(in.Title, 120):
		f["title"] = "Use at most 120 characters."
	}
	if tooLong(in.Summary, 200) {
		f["summary"] = "Use at most 200 characters."
	}
	if tooLong(in.Description, 5000) {
		f["description"] = "Use at most 5000 characters."
	}
	if tooLong(in.Color, 40) {
		f["color"] = "Use at most 40 characters."
	}
	if in.ImageURL != "" && (tooLong(in.ImageURL, 500) || !validImageURL(in.ImageURL)) {
		f["image_url"] = "Use a site path like /products/tee.jpg or an https:// link."
	}
	if in.Status != ProductDraft && in.Status != ProductActive && in.Status != ProductArchived {
		f["status"] = "Choose draft, active or archived."
	}
	switch {
	case in.PriceCents < 0 || in.PriceCents > maxPriceCents:
		f["price_cents"] = fmt.Sprintf("Enter a price between 0 and %s.", cart.Money(maxPriceCents, currency))
	case in.PriceCents == 0 && in.Status == ProductActive:
		f["price_cents"] = "An active product needs a price."
	}
	if in.CompareAtCents != nil && (*in.CompareAtCents <= in.PriceCents || *in.CompareAtCents > maxPriceCents) {
		f["compare_at_cents"] = "The compare-at price must be higher than the price."
	}
	if in.Status == ProductActive && in.ImageURL == "" {
		f["image_url"] = "An active product needs an image."
	}
	if len(in.Variants) == 0 {
		f["variants"] = "Add at least one size."
	}
	if len(in.Variants) > maxVariants {
		f["variants"] = fmt.Sprintf("Use at most %d sizes.", maxVariants)
	}
	sizes, skus := map[string]bool{}, map[string]bool{}
	for i, v := range in.Variants {
		key := func(field string) string { return fmt.Sprintf("variants.%d.%s", i, field) }
		switch {
		case v.Size == "":
			f[key("size")] = "Enter a size."
		case tooLong(v.Size, 20):
			f[key("size")] = "Use at most 20 characters."
		case sizes[strings.ToLower(v.Size)]:
			f[key("size")] = "This size is listed twice."
		}
		sizes[strings.ToLower(v.Size)] = true
		switch {
		case !skuPattern.MatchString(v.SKU):
			f[key("sku")] = "Use letters, digits, - or _ (max 64)."
		case skus[v.SKU]:
			f[key("sku")] = "This SKU is listed twice."
		}
		skus[v.SKU] = true
		if v.Stock < 0 || v.Stock > maxStock {
			f[key("stock")] = fmt.Sprintf("Enter 0–%d.", maxStock)
		}
	}
	in.Shipping.validate(f)
	return f
}

// ── Handlers ─────────────────────────────────────────────────────────

func (h *handler) listCategories(c echo.Context) error {
	rows, err := h.q.ListCategories(c.Request().Context())
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, rows)
}

func productID(c echo.Context) (uuid.UUID, error) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		return uuid.Nil, httpx.NotFound("Product not found.")
	}
	return id, nil
}

func loadProductForm(ctx context.Context, q *db.Queries, p db.Product) (ProductForm, error) {
	vs, err := q.ListVariantsByProduct(ctx, p.ID)
	if err != nil {
		return ProductForm{}, fmt.Errorf("list variants: %w", err)
	}
	cats, err := q.ListCategoriesForProduct(ctx, p.ID)
	if err != nil {
		return ProductForm{}, fmt.Errorf("list categories: %w", err)
	}
	imgs, err := q.ListImagesByProduct(ctx, p.ID)
	if err != nil {
		return ProductForm{}, fmt.Errorf("list images: %w", err)
	}
	f := ProductForm{
		ID: p.ID, Slug: p.Slug, VendorID: p.VendorID, Title: p.Title, Summary: p.Summary,
		Description: p.Description, Color: p.Color, ImageURL: p.ImageUrl, Status: p.Status,
		Currency: p.Currency, PriceCents: p.PriceCents, CompareAtCents: p.CompareAtCents, UpdatedAt: p.UpdatedAt,
		Shipping: Shipping{
			WeightG: p.WeightG, LengthMM: p.LengthMm, WidthMM: p.WidthMm, HeightMM: p.HeightMm,
			WeightUnit: p.WeightUnit, DimUnit: p.DimUnit, FreeShipping: p.FreeShipping,
		},
		CategoryIDs: make([]uuid.UUID, 0, len(cats)),
		Variants:    make([]VariantForm, 0, len(vs)),
		Images:      make([]ImageRef, 0, len(imgs)),
	}
	for _, c := range cats {
		f.CategoryIDs = append(f.CategoryIDs, c.ID)
	}
	for _, v := range vs {
		vf := VariantForm{Size: v.Size, SKU: v.Sku, Stock: v.Stock, Position: v.Position}
		if v.ImageID.Valid {
			id := v.ImageID.UUID
			vf.ImageID = &id
		}
		f.Variants = append(f.Variants, vf)
	}
	for _, img := range imgs {
		f.Images = append(f.Images, ImageRef{ID: img.ID, URL: img.Url, Position: img.Position})
	}
	return f, nil
}

func (h *handler) getProduct(c echo.Context) error {
	id, err := productID(c)
	if err != nil {
		return err
	}
	ctx := c.Request().Context()
	p, err := h.q.GetProductForVendor(ctx, db.GetProductForVendorParams{ID: id, VendorID: currentVendor(c).ID})
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Product not found.")
	}
	if err != nil {
		return err
	}
	f, err := loadProductForm(ctx, h.q, p)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, f)
}

// checkCategories validates the chosen categories.
func checkCategories(ctx context.Context, q *db.Queries, in productInput) error {
	if len(in.CategoryIDs) > 0 {
		n, err := q.CountCategories(ctx, in.CategoryIDs)
		if err != nil {
			return err
		}
		if int(n) != len(uniqueIDs(in.CategoryIDs)) {
			return httpx.Validation(map[string]string{"category_ids": "Choose categories from the list."})
		}
	}
	return nil
}

func uniqueIDs(ids []uuid.UUID) []uuid.UUID {
	seen := map[uuid.UUID]bool{}
	out := make([]uuid.UUID, 0, len(ids))
	for _, id := range ids {
		if !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	return out
}

// skuConflict turns a duplicate-SKU error into a 422 on the right row.
func skuConflict(err error, in productInput) error {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" && strings.Contains(pgErr.ConstraintName, "sku") {
		for i, v := range in.Variants {
			if strings.Contains(pgErr.Detail, "("+v.SKU+")") {
				return httpx.Validation(map[string]string{fmt.Sprintf("variants.%d.sku", i): "This SKU is used by another product."})
			}
		}
		return httpx.Validation(map[string]string{"variants": "A SKU is used by another product."})
	}
	return err
}

func setCategories(ctx context.Context, q *db.Queries, productID uuid.UUID, ids []uuid.UUID) error {
	if err := q.ClearProductCategories(ctx, productID); err != nil {
		return fmt.Errorf("clear categories: %w", err)
	}
	if len(ids) == 0 {
		return nil
	}
	return q.AddProductCategories(ctx, db.AddProductCategoriesParams{ProductID: productID, CategoryIds: uniqueIDs(ids)})
}

// uniqueSlug derives a URL slug from s that no row uses yet: "tee", "tee-2", …
func uniqueSlug(ctx context.Context, s string, taken func(context.Context, string) (bool, error)) (string, error) {
	base := slugify(s)
	if base == "" {
		base = "item"
	}
	slug := base
	for i := 2; ; i++ {
		t, err := taken(ctx, slug)
		if err != nil {
			return "", err
		}
		if !t {
			return slug, nil
		}
		if i > 1000 {
			return "", errors.New("no free slug")
		}
		slug = fmt.Sprintf("%s-%d", base, i)
	}
}

var nonSlug = regexp.MustCompile(`[^a-z0-9]+`)

func slugify(s string) string {
	s = nonSlug.ReplaceAllString(strings.ToLower(s), "-")
	s = strings.Trim(s, "-")
	if len(s) > 60 {
		s = strings.TrimRight(s[:60], "-")
	}
	return s
}

// checkCurrency refuses an amount typed in a currency the vendor no longer sells
// in, so an old price or fee never becomes the same number in the new currency.
func checkCurrency(typedIn, vendor string) error {
	if typedIn == vendor {
		return nil
	}
	return httpx.New(http.StatusConflict, "currency_changed",
		fmt.Sprintf("This shop now sells in %s, but this amount was entered in %s. Enter a new one.", vendor, typedIn))
}

func (h *handler) createProduct(c echo.Context) error {
	var in productInput
	if err := httpx.Bind(c, &in); err != nil {
		return err
	}
	in.normalize()
	if f := in.validate(currentVendor(c).Currency); len(f) > 0 {
		return httpx.Validation(f)
	}
	ctx := c.Request().Context()
	vendorID := currentVendor(c).ID

	tx, err := h.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := h.q.WithTx(tx)
	currency, err := q.ShareVendorCurrency(ctx, vendorID)
	if err != nil {
		return fmt.Errorf("lock vendor currency: %w", err)
	}
	if err := checkCurrency(cmp.Or(in.Currency, currency), currency); err != nil {
		return err
	}
	if err := checkCategories(ctx, q, in); err != nil {
		return err
	}
	slug, err := uniqueSlug(ctx, in.Title, q.ProductSlugTaken)
	if err != nil {
		return err
	}
	p, err := q.CreateProduct(ctx, db.CreateProductParams{
		VendorID: vendorID, Title: in.Title, Slug: slug, Summary: in.Summary, Description: in.Description,
		Color: in.Color, ImageUrl: in.ImageURL, Status: in.Status, CodEligible: true,
		Currency: currency, PriceCents: in.PriceCents, CompareAtCents: in.CompareAtCents, Attributes: []byte("{}"),
		WeightG: in.WeightG, LengthMm: in.LengthMM, WidthMm: in.WidthMM, HeightMm: in.HeightMM,
		WeightUnit: in.WeightUnit, DimUnit: in.DimUnit, FreeShipping: in.FreeShipping,
	})
	if err != nil {
		return fmt.Errorf("create product: %w", err)
	}
	for i, v := range in.Variants {
		if err := q.InsertVariant(ctx, db.InsertVariantParams{
			ProductID: p.ID, Sku: v.SKU, Size: v.Size, Position: int32(i), Stock: v.Stock,
		}); err != nil {
			return skuConflict(err, in)
		}
	}
	if err := setCategories(ctx, q, p.ID, in.CategoryIDs); err != nil {
		return err
	}
	f, err := loadProductForm(ctx, q, p)
	if err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}
	return c.JSON(http.StatusCreated, f)
}

func errProductChanged() error {
	return httpx.New(http.StatusConflict, "product_changed",
		"Someone else saved this product while you were editing. Reload to see their changes.")
}

func (h *handler) updateProduct(c echo.Context) error {
	id, err := productID(c)
	if err != nil {
		return err
	}
	var in productInput
	if err := httpx.Bind(c, &in); err != nil {
		return err
	}
	in.normalize()
	f := in.validate(currentVendor(c).Currency)
	if in.UpdatedAt == nil {
		f["updated_at"] = "Missing the version you edited; reload the product."
	}
	if len(f) > 0 {
		return httpx.Validation(f)
	}
	ctx := c.Request().Context()
	vendorID := currentVendor(c).ID

	tx, err := h.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := h.q.WithTx(tx)

	// Vendor before product: a currency switch locks in that order too.
	currency, err := q.ShareVendorCurrency(ctx, vendorID)
	if err != nil {
		return fmt.Errorf("lock vendor currency: %w", err)
	}
	cur, err := q.LockProductForVendor(ctx, db.LockProductForVendorParams{ID: id, VendorID: vendorID})
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Product not found.")
	}
	if err != nil {
		return err
	}
	if err := checkCurrency(cmp.Or(in.Currency, cur.Currency), currency); err != nil {
		return err
	}
	if !cur.UpdatedAt.Equal(*in.UpdatedAt) {
		return errProductChanged()
	}
	if err := checkCategories(ctx, q, in); err != nil {
		return err
	}
	p, err := q.UpdateProduct(ctx, db.UpdateProductParams{
		ID: id, ExpectedUpdatedAt: cur.UpdatedAt,
		Title: in.Title, Summary: in.Summary, Description: in.Description,
		Color: in.Color, ImageUrl: in.ImageURL, Status: in.Status,
		Currency: currency, PriceCents: in.PriceCents, CompareAtCents: in.CompareAtCents,
		WeightG: in.WeightG, LengthMm: in.LengthMM, WidthMm: in.WidthMM, HeightMm: in.HeightMM,
		WeightUnit: in.WeightUnit, DimUnit: in.DimUnit, FreeShipping: in.FreeShipping,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return errProductChanged()
	}
	if err != nil {
		return fmt.Errorf("update product: %w", err)
	}

	existing, err := q.ListVariantsByProduct(ctx, id)
	if err != nil {
		return fmt.Errorf("list variants: %w", err)
	}
	have := map[string]db.ProductVariant{}
	for _, v := range existing {
		have[v.Size] = v
	}
	keep := make([]string, 0, len(in.Variants))
	for _, v := range in.Variants {
		keep = append(keep, v.Size)
	}
	// Removed sizes go first so their SKUs can be reused by the new rows.
	if err := q.DeleteVariantsExcept(ctx, db.DeleteVariantsExceptParams{ProductID: id, KeepSizes: keep}); err != nil {
		return fmt.Errorf("delete variants: %w", err)
	}
	for i, v := range in.Variants {
		old, exists := have[v.Size]
		if !exists {
			if err := q.InsertVariant(ctx, db.InsertVariantParams{
				ProductID: id, Sku: v.SKU, Size: v.Size, Position: int32(i), Stock: v.Stock,
			}); err != nil {
				return skuConflict(err, in)
			}
			continue
		}
		if err := q.UpdateVariantDetails(ctx, db.UpdateVariantDetailsParams{
			ProductID: id, Size: v.Size, Sku: v.SKU, Position: int32(i),
		}); err != nil {
			return skuConflict(err, in)
		}
		was := old.Stock // no stock_was: treat the value as an absolute set
		if v.StockWas != nil {
			was = *v.StockWas
		}
		if delta := v.Stock - was; delta != 0 {
			n, err := q.AdjustVariantStock(ctx, db.AdjustVariantStockParams{ProductID: id, Size: v.Size, Delta: delta})
			if err != nil {
				return fmt.Errorf("adjust stock: %w", err)
			}
			if n == 0 {
				return httpx.New(http.StatusConflict, "stock_changed", fmt.Sprintf(
					"Size %s sold units while you were editing, so this change would take stock below zero. Reload and try again.", v.Size))
			}
		}
	}
	for _, v := range in.Variants {
		imgID := uuid.NullUUID{}
		if v.ImageID != nil {
			imgID = uuid.NullUUID{UUID: *v.ImageID, Valid: true}
		}
		if err := q.SetVariantImageID(ctx, db.SetVariantImageIDParams{
			ProductID: id, Size: v.Size, ImageID: imgID,
		}); err != nil {
			return fmt.Errorf("set variant image: %w", err)
		}
	}
	if err := setCategories(ctx, q, id, in.CategoryIDs); err != nil {
		return err
	}
	form, err := loadProductForm(ctx, q, p)
	if err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}
	return c.JSON(http.StatusOK, form)
}

// archiveProduct hides a product from the store. Orders keep their snapshots.
func (h *handler) archiveProduct(c echo.Context) error {
	id, err := productID(c)
	if err != nil {
		return err
	}
	n, err := h.q.ArchiveProduct(c.Request().Context(), db.ArchiveProductParams{ID: id, VendorID: currentVendor(c).ID})
	if err != nil {
		return err
	}
	if n == 0 {
		return httpx.NotFound("Product not found.")
	}
	return c.NoContent(http.StatusNoContent)
}
