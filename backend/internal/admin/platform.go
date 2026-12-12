package admin

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/labstack/echo/v4"
)

// Platform administration, super admins only (/admin/platform; others get
// 404; closed with 403 while acting as a vendor): organizations, vendors,
// coupons, categories, the masquerade audit log, and read-only lists of
// every vendor's orders and products (platform_lists.go). Members are managed
// on the vendor screens (/admin/vendors/:vendor/members).

func registerPlatform(g *echo.Group, h *handler) {
	g.GET("/orgs", h.listOrgs)
	g.POST("/orgs", h.createOrg)
	g.GET("/vendors", h.listAllVendors)
	g.POST("/vendors", h.createVendor)
	g.PUT("/vendors/:id", h.updateVendor)
	g.GET("/coupons", h.listCoupons)
	g.POST("/coupons", h.createCoupon)
	g.PUT("/coupons/:id", h.updateCoupon)
	g.DELETE("/coupons/:id", h.deleteCoupon)
	g.GET("/categories", h.listCategories)
	g.POST("/categories", h.createCategory)
	g.PUT("/categories/:id", h.updateCategory)
	g.DELETE("/categories/:id", h.deleteCategory)
	g.GET("/audit", h.listAudit)
	g.GET("/orders", h.listPlatformOrders)
	g.GET("/products", h.listPlatformProducts)
	g.GET("/users", h.listUsers)
	g.GET("/users/:id", h.getUser)
	g.PATCH("/users/:id", h.updateUser)
	g.POST("/users/:id/password-reset", h.sendPasswordReset)
}

func pathID(c echo.Context, what string) (uuid.UUID, error) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		return uuid.Nil, httpx.NotFound(what + " not found.")
	}
	return id, nil
}

func isUnique(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

// ── Organizations ────────────────────────────────────────────────────

func (h *handler) listOrgs(c echo.Context) error {
	rows, err := h.q.ListOrganizations(c.Request().Context())
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, rows)
}

func (h *handler) createOrg(c echo.Context) error {
	var req struct {
		Name string `json:"name"`
	}
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" || tooLong(req.Name, 100) {
		return httpx.Validation(map[string]string{"name": "Enter a name of 1–100 characters."})
	}
	ctx := c.Request().Context()
	slug, err := uniqueSlug(ctx, req.Name, h.q.OrgSlugTaken)
	if err != nil {
		return err
	}
	o, err := h.q.CreateOrganization(ctx, db.CreateOrganizationParams{Name: req.Name, Slug: slug})
	if isUnique(err) {
		return httpx.New(http.StatusConflict, "slug_taken", "Another organization was just created with this name. Try again.")
	}
	if err != nil {
		return err
	}
	return c.JSON(http.StatusCreated, o)
}

// ── Vendors ──────────────────────────────────────────────────────────

type vendorInput struct {
	OrgID             uuid.UUID `json:"org_id"` // create only
	Name              string    `json:"name"`
	Location          string    `json:"location"`
	NotificationEmail string    `json:"notification_email"` // "" => no vendor emails
	CodEnabled        bool      `json:"cod_enabled"`
	CommissionBps     int32     `json:"commission_bps"`
	DispatchSLA       string    `json:"dispatch_sla"`
	Active            bool      `json:"active"`
}

func (in *vendorInput) validate() map[string]string {
	in.Name, in.Location = strings.TrimSpace(in.Name), strings.TrimSpace(in.Location)
	in.NotificationEmail = strings.TrimSpace(in.NotificationEmail)
	f := map[string]string{}
	if in.Name == "" || tooLong(in.Name, 100) {
		f["name"] = "Enter a name of 1–100 characters."
	}
	if tooLong(in.Location, 100) {
		f["location"] = "Use at most 100 characters."
	}
	if in.NotificationEmail != "" && !httpx.ValidEmail(in.NotificationEmail) {
		f["notification_email"] = "Enter a valid email address, or leave it empty."
	}
	if in.CommissionBps < 0 || in.CommissionBps > 10000 {
		f["commission_bps"] = "Enter a commission between 0% and 100%."
	}
	switch in.DispatchSLA {
	case "24h", "48h", "3-5d":
	default:
		f["dispatch_sla"] = "Choose 24h, 48h or 3-5d."
	}
	return f
}

func (in vendorInput) email() *string {
	if in.NotificationEmail == "" {
		return nil
	}
	return &in.NotificationEmail
}

func (h *handler) listAllVendors(c echo.Context) error {
	rows, err := h.q.ListAllVendors(c.Request().Context())
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, rows)
}

func (h *handler) createVendor(c echo.Context) error {
	var in vendorInput
	if err := httpx.Bind(c, &in); err != nil {
		return err
	}
	f := in.validate()
	if in.OrgID == uuid.Nil {
		f["org_id"] = "Choose an organization."
	}
	if len(f) > 0 {
		return httpx.Validation(f)
	}
	ctx := c.Request().Context()
	if _, err := h.q.GetOrganization(ctx, in.OrgID); errors.Is(err, pgx.ErrNoRows) {
		return httpx.Validation(map[string]string{"org_id": "Choose an organization."})
	} else if err != nil {
		return err
	}
	slug, err := uniqueSlug(ctx, in.Name, h.q.VendorSlugTaken)
	if err != nil {
		return err
	}
	v, err := h.q.CreateVendor(ctx, db.CreateVendorParams{
		OrgID: in.OrgID, Name: in.Name, Slug: slug, Location: in.Location, NotificationEmail: in.email(),
		CodEnabled: in.CodEnabled, CommissionBps: in.CommissionBps, DispatchSla: in.DispatchSLA,
	})
	if isUnique(err) {
		return httpx.New(http.StatusConflict, "slug_taken", "Another vendor was just created with this name. Try again.")
	}
	if err != nil {
		return err
	}
	return c.JSON(http.StatusCreated, v)
}

// updateVendor changes everything but the vendor's org and slug. Deactivating
// hides its products from the store; open orders are unaffected.
func (h *handler) updateVendor(c echo.Context) error {
	id, err := pathID(c, "Vendor")
	if err != nil {
		return err
	}
	var in vendorInput
	if err := httpx.Bind(c, &in); err != nil {
		return err
	}
	if f := in.validate(); len(f) > 0 {
		return httpx.Validation(f)
	}
	v, err := h.q.UpdateVendor(c.Request().Context(), db.UpdateVendorParams{
		ID: id, Name: in.Name, Location: in.Location, NotificationEmail: in.email(),
		CodEnabled: in.CodEnabled, CommissionBps: in.CommissionBps, DispatchSla: in.DispatchSLA, Active: in.Active,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Vendor not found.")
	}
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, v)
}

// ── Coupons ──────────────────────────────────────────────────────────

var couponCode = regexp.MustCompile(`^[A-Z0-9][A-Z0-9_-]{2,31}$`)

type couponInput struct {
	Code             string     `json:"code"` // create only
	Kind             string     `json:"kind"`
	Value            int64      `json:"value"` // percent: 1–100; fixed: cents
	MinSubtotalCents int64      `json:"min_subtotal_cents"`
	MaxUses          *int32     `json:"max_uses"`
	ExpiresAt        *time.Time `json:"expires_at"`
	Active           bool       `json:"active"`
}

func (in *couponInput) validate() map[string]string {
	in.Code = strings.ToUpper(strings.TrimSpace(in.Code))
	f := map[string]string{}
	switch in.Kind {
	case "percent":
		if in.Value < 1 || in.Value > 100 {
			f["value"] = "Enter a percentage from 1 to 100."
		}
	case "fixed":
		if in.Value < 1 || in.Value > maxPriceCents {
			f["value"] = "Enter an amount above $0."
		}
	default:
		f["kind"] = "Choose percent or fixed amount."
	}
	if in.MinSubtotalCents < 0 || in.MinSubtotalCents > maxPriceCents {
		f["min_subtotal_cents"] = "Enter $0 or more."
	}
	if in.MaxUses != nil && *in.MaxUses < 1 {
		f["max_uses"] = "Enter 1 or more, or leave empty for unlimited."
	}
	return f
}

func (h *handler) listCoupons(c echo.Context) error {
	rows, err := h.q.ListCoupons(c.Request().Context())
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, rows)
}

func (h *handler) createCoupon(c echo.Context) error {
	var in couponInput
	if err := httpx.Bind(c, &in); err != nil {
		return err
	}
	f := in.validate()
	if !couponCode.MatchString(in.Code) {
		f["code"] = "Use 3–32 letters, digits, - or _."
	}
	if len(f) > 0 {
		return httpx.Validation(f)
	}
	cp, err := h.q.CreateCoupon(c.Request().Context(), db.CreateCouponParams{
		Code: in.Code, Kind: in.Kind, Value: in.Value, MinSubtotalCents: in.MinSubtotalCents,
		MaxUses: in.MaxUses, ExpiresAt: in.ExpiresAt, Active: in.Active,
	})
	if isUnique(err) {
		return httpx.Validation(map[string]string{"code": "This code already exists."})
	}
	if err != nil {
		return err
	}
	return c.JSON(http.StatusCreated, cp)
}

// updateCoupon changes the terms of a coupon; its code stays. max_uses can
// not go below the uses already redeemed.
func (h *handler) updateCoupon(c echo.Context) error {
	id, err := pathID(c, "Coupon")
	if err != nil {
		return err
	}
	var in couponInput
	if err := httpx.Bind(c, &in); err != nil {
		return err
	}
	if f := in.validate(); len(f) > 0 {
		return httpx.Validation(f)
	}
	ctx := c.Request().Context()
	cur, err := h.q.GetCouponByID(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Coupon not found.")
	}
	if err != nil {
		return err
	}
	if in.MaxUses != nil && *in.MaxUses < cur.UsedCount {
		return httpx.Validation(map[string]string{"max_uses": fmt.Sprintf("Already used %d times; enter at least that.", cur.UsedCount)})
	}
	cp, err := h.q.UpdateCoupon(ctx, db.UpdateCouponParams{
		ID: id, Kind: in.Kind, Value: in.Value, MinSubtotalCents: in.MinSubtotalCents,
		MaxUses: in.MaxUses, ExpiresAt: in.ExpiresAt, Active: in.Active,
	})
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23514" { // redeemed in between
		return httpx.Validation(map[string]string{"max_uses": "Lower than the uses already redeemed."})
	}
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, cp)
}

// deleteCoupon deletes a coupon nobody used; a used one is deactivated
// instead, so past orders still name it.
func (h *handler) deleteCoupon(c echo.Context) error {
	id, err := pathID(c, "Coupon")
	if err != nil {
		return err
	}
	ctx := c.Request().Context()
	n, err := h.q.DeleteUnusedCoupon(ctx, id)
	if err != nil {
		return err
	}
	if n == 1 {
		return c.JSON(http.StatusOK, map[string]bool{"deleted": true})
	}
	n, err = h.q.DeactivateCoupon(ctx, id)
	if err != nil {
		return err
	}
	if n == 0 {
		return httpx.NotFound("Coupon not found.")
	}
	return c.JSON(http.StatusOK, map[string]bool{"deleted": false})
}

// ── Categories ───────────────────────────────────────────────────────

type categoryInput struct {
	Name     string        `json:"name"`
	Slug     string        `json:"slug"` // optional; derived from the name when empty
	ParentID uuid.NullUUID `json:"parent_id"`
	Position int32         `json:"position"`
}

// check validates a category; id is uuid.Nil when creating. Categories are at
// most two levels deep (the store's filter matches a category and its children).
func (h *handler) checkCategory(ctx context.Context, id uuid.UUID, in *categoryInput) error {
	in.Name, in.Slug = strings.TrimSpace(in.Name), slugify(strings.TrimSpace(in.Slug))
	f := map[string]string{}
	if in.Name == "" || tooLong(in.Name, 60) {
		f["name"] = "Enter a name of 1–60 characters."
	}
	if in.Slug == "" {
		in.Slug = slugify(in.Name)
	}
	if in.Position < 0 || in.Position > 1000 {
		f["position"] = "Enter 0–1000."
	}
	if in.ParentID.Valid {
		p, err := h.q.GetCategory(ctx, in.ParentID.UUID)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			f["parent_id"] = "Choose a category from the list."
		case err != nil:
			return err
		case p.ID == id:
			f["parent_id"] = "A category can't be its own parent."
		case p.ParentID.Valid:
			f["parent_id"] = "Choose a top-level category (two levels at most)."
		}
		if _, bad := f["parent_id"]; !bad && id != uuid.Nil {
			kids, err := h.childCount(ctx, id)
			if err != nil {
				return err
			}
			if kids > 0 {
				f["parent_id"] = "This category has sub-categories, so it must stay top-level."
			}
		}
	}
	if len(f) == 0 {
		taken, err := h.q.CategorySlugTaken(ctx, db.CategorySlugTakenParams{Slug: in.Slug, ExceptID: id})
		if err != nil {
			return err
		}
		if taken {
			f["slug"] = "Another category uses this slug."
		}
	}
	if len(f) > 0 {
		return httpx.Validation(f)
	}
	return nil
}

func (h *handler) childCount(ctx context.Context, id uuid.UUID) (int, error) {
	cats, err := h.q.ListCategories(ctx)
	if err != nil {
		return 0, err
	}
	n := 0
	for _, c := range cats {
		if c.ParentID.Valid && c.ParentID.UUID == id {
			n++
		}
	}
	return n, nil
}

func (h *handler) createCategory(c echo.Context) error {
	var in categoryInput
	if err := httpx.Bind(c, &in); err != nil {
		return err
	}
	ctx := c.Request().Context()
	if err := h.checkCategory(ctx, uuid.Nil, &in); err != nil {
		return err
	}
	cat, err := h.q.CreateCategory(ctx, db.CreateCategoryParams{ParentID: in.ParentID, Name: in.Name, Slug: in.Slug, Position: in.Position})
	if isUnique(err) {
		return httpx.Validation(map[string]string{"slug": "Another category uses this slug."})
	}
	if err != nil {
		return err
	}
	return c.JSON(http.StatusCreated, cat)
}

func (h *handler) updateCategory(c echo.Context) error {
	id, err := pathID(c, "Category")
	if err != nil {
		return err
	}
	var in categoryInput
	if err := httpx.Bind(c, &in); err != nil {
		return err
	}
	ctx := c.Request().Context()
	if _, err := h.q.GetCategory(ctx, id); errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Category not found.")
	} else if err != nil {
		return err
	}
	if err := h.checkCategory(ctx, id, &in); err != nil {
		return err
	}
	cat, err := h.q.UpdateCategory(ctx, db.UpdateCategoryParams{ID: id, ParentID: in.ParentID, Name: in.Name, Slug: in.Slug, Position: in.Position})
	if isUnique(err) {
		return httpx.Validation(map[string]string{"slug": "Another category uses this slug."})
	}
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, cat)
}

func (h *handler) deleteCategory(c echo.Context) error {
	id, err := pathID(c, "Category")
	if err != nil {
		return err
	}
	ctx := c.Request().Context()
	n, err := h.q.DeleteCategory(ctx, id)
	if err != nil {
		return err
	}
	if n == 1 {
		return c.NoContent(http.StatusNoContent)
	}
	if _, err := h.q.GetCategory(ctx, id); errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Category not found.")
	} else if err != nil {
		return err
	}
	return httpx.New(http.StatusConflict, "category_in_use", "Only an empty category can be deleted: move its products and sub-categories first.")
}
