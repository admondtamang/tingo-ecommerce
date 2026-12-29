// Package admin serves the back office. Vendor screens live under
// /admin/vendors/:vendor and every query there is scoped to that one vendor:
// its orders and catalog, plus the members of the organization that owns it.
// Org members reach every vendor of their organizations. Super admins also get
// /admin/platform: organizations, vendors, users, coupons and categories. They
// can open any vendor's screens directly, or act as the vendor (masquerade.go);
// every change they make is written to admin_audit.
package admin

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/admondtamang/simple-ecommerce/backend/internal/address"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/auth"
	"github.com/admondtamang/simple-ecommerce/backend/internal/checkout"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/admondtamang/simple-ecommerce/backend/internal/shipping"
	"github.com/admondtamang/simple-ecommerce/backend/internal/storage"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
)

// Vendor order statuses and the moves allowed between them. Cancelling puts the
// stock back; collected and cancelled are final.
const (
	StatusPending        = "pending"
	StatusOutForDelivery = "out_for_delivery"
	StatusCollected      = "collected"
	StatusCancelled      = "cancelled"
)

var transitions = map[string][]string{
	StatusPending:        {StatusOutForDelivery, StatusCancelled},
	StatusOutForDelivery: {StatusCollected, StatusCancelled},
}

func canMove(from, to string) bool {
	for _, s := range transitions[from] {
		if s == to {
			return true
		}
	}
	return false
}

type handler struct {
	pool     *pgxpool.Pool
	q        *db.Queries
	sess     *auth.Sessions
	log      *slog.Logger
	storage  *storage.Client
	carriers *shipping.Carriers
	devLogin bool
	now      func() time.Time
}

// Register mounts /admin. Sign-in itself is /auth/login (shared with the
// store); /admin/dev-login is the password-less test picker (DEV_LOGIN only).
func Register(g *echo.Group, d app.Deps, sess *auth.Sessions, carriers *shipping.Carriers) {
	h := &handler{pool: d.Pool, q: d.Q, sess: sess, log: d.Log, storage: d.Storage, carriers: carriers, devLogin: d.Cfg.DevLogin, now: time.Now}

	g.GET("/dev-login", h.devUsers)
	g.POST("/dev-login", h.devSignIn)

	adm := g.Group("", auth.RequireUser, h.requireAdmin, h.auditSuperAdmin)
	adm.GET("/me", h.me)
	// Outside the platform group: switching vendors while acting is allowed.
	adm.POST("/platform/vendors/:id/act", h.startActing)
	adm.POST("/act/exit", h.exitActing)
	adm.GET("/categories", h.listCategories)

	v := adm.Group("/vendors/:vendor", h.requireVendor)
	v.GET("", h.getVendor)
	v.PUT("/profile", h.updateVendorProfile)
	v.PUT("/shipping", h.updateVendorShipping)
	v.PUT("/currency", h.updateVendorCurrency, h.requireOwner)
	v.GET("/orders", h.listOrders)
	v.GET("/orders/:id", h.getOrder)
	v.PATCH("/orders/:id", h.updateOrder)
	v.PUT("/orders/:id/tracking", h.updateTracking)
	v.POST("/orders/:id/notes", h.addOrderNote)
	v.POST("/orders/:id/emails/:email/retry", h.retryOrderEmail)
	v.GET("/products", h.listProducts)
	v.POST("/products", h.createProduct)
	v.GET("/products/:id", h.getProduct)
	v.PUT("/products/:id", h.updateProduct)
	v.DELETE("/products/:id", h.archiveProduct)
	v.POST("/products/:id/images", h.uploadImages, middleware.BodyLimit("50M"))
	v.DELETE("/products/:id/images/:image_id", h.deleteImage)
	v.PUT("/products/:id/images/reorder", h.reorderImages)
	v.GET("/members", h.listMembers)
	v.POST("/members", h.addMember, h.requireOwner)
	v.PATCH("/members/:user", h.updateMember, h.requireOwner)
	v.DELETE("/members/:user", h.removeMember, h.requireOwner)

	registerPlatform(adm.Group("/platform", h.requireSuperAdmin), h)
}

// ── Dev sign-in (test only) ──────────────────────────────────────────

func (h *handler) requireDev() error {
	if !h.devLogin {
		return httpx.New(http.StatusNotFound, "dev_login_disabled", "Password-less sign-in is turned off.")
	}
	return nil
}

func (h *handler) devUsers(c echo.Context) error {
	if err := h.requireDev(); err != nil {
		return err
	}
	users, err := h.q.ListDevLoginUsers(c.Request().Context())
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, users)
}

func (h *handler) devSignIn(c echo.Context) error {
	if err := h.requireDev(); err != nil {
		return err
	}
	var req struct {
		Email string `json:"email"`
	}
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	ctx := c.Request().Context()
	u, err := h.q.GetUserByEmail(ctx, strings.TrimSpace(req.Email))
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.Validation(map[string]string{"email": "No admin account with this email."})
	}
	if err != nil {
		return err
	}
	me, err := h.buildMe(ctx, u, nil)
	if err != nil {
		return err
	}
	if !u.IsSuperAdmin && len(me.Orgs) == 0 {
		return httpx.Validation(map[string]string{"email": "This account has no admin access."})
	}
	if err := h.sess.Issue(ctx, h.q, c, u.ID); err != nil {
		return err
	}
	return c.JSON(http.StatusOK, me)
}

// ── Access ───────────────────────────────────────────────────────────

const (
	ctxVendor  = "admin.vendor"
	ctxOrgRole = "admin.org_role"
)

// currentVendor is the vendor of a /admin/vendors/:vendor request.
func currentVendor(c echo.Context) db.Vendor { return c.Get(ctxVendor).(db.Vendor) }

func currentUser(c echo.Context) db.User {
	u, _ := auth.CurrentUser(c)
	return u
}

func forbidden(msg string) error {
	return httpx.New(http.StatusForbidden, "forbidden", msg)
}

// requireAdmin lets in super admins and members of at least one organization.
// A signed-in customer gets 403.
func (h *handler) requireAdmin(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		u := currentUser(c)
		if !u.IsSuperAdmin {
			ms, err := h.q.ListMembershipsForUser(c.Request().Context(), u.ID)
			if err != nil {
				return err
			}
			if len(ms) == 0 {
				return forbidden("This account has no admin access.")
			}
		}
		return next(c)
	}
}

// requireSuperAdmin guards the platform screens. They are closed while the
// session acts as a vendor, so platform changes never mix with vendor work.
func (h *handler) requireSuperAdmin(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		if !currentUser(c).IsSuperAdmin {
			return httpx.NotFound("Not found.")
		}
		if _, acting := auth.CurrentActing(c); acting {
			return httpx.New(http.StatusForbidden, "acting_as_vendor", "Exit the vendor view to use the platform screens.")
		}
		return next(c)
	}
}

// requireOwner allows org owners and super admins acting as the vendor
// (staff may not manage members or switch the currency).
func (h *handler) requireOwner(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		if c.Get(ctxOrgRole).(string) != RoleOwner {
			return forbidden("Only organization owners can do this.")
		}
		return next(c)
	}
}

// requireVendor checks the :vendor path param against the caller's access:
// members of the vendor's organization (owners and staff), and super admins
// (owner rights, every vendor; their changes are audited). A vendor the caller
// cannot see answers 404, the same as one that does not exist.
func (h *handler) requireVendor(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		notFound := httpx.NotFound("Vendor not found.")
		id, err := uuid.Parse(c.Param("vendor"))
		if err != nil {
			return notFound
		}
		ctx := c.Request().Context()
		v, err := h.q.GetVendor(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return notFound
		}
		if err != nil {
			return err
		}
		u := currentUser(c)
		role := RoleOwner
		if !u.IsSuperAdmin {
			m, err := h.q.GetMembership(ctx, db.GetMembershipParams{OrgID: v.OrgID, UserID: u.ID})
			if errors.Is(err, pgx.ErrNoRows) {
				return notFound
			}
			if err != nil {
				return err
			}
			role = m.Role
		}
		c.Set(ctxVendor, v)
		c.Set(ctxOrgRole, role)
		return next(c)
	}
}

// VendorRef is one entry of the vendor switcher.
type VendorRef struct {
	ID       uuid.UUID `json:"id"`
	Name     string    `json:"name"`
	Slug     string    `json:"slug"`
	Active   bool      `json:"active"`
	Currency string    `json:"currency"`
}

// OrgRef is an organization the user can work in, with its vendors.
type OrgRef struct {
	ID      uuid.UUID   `json:"id"`
	Name    string      `json:"name"`
	Role    string      `json:"role"` // owner | staff
	Vendors []VendorRef `json:"vendors"`
}

type Me struct {
	ID           uuid.UUID `json:"id"`
	Email        string    `json:"email"`
	Name         string    `json:"name"`
	IsSuperAdmin bool      `json:"is_super_admin"`
	// Orgs feeds the vendor switcher. A super admin has none, except the one
	// vendor they act as.
	Orgs   []OrgRef   `json:"orgs"`
	Acting *ActingRef `json:"acting"`
}

// ActingRef describes a super admin's masquerade.
type ActingRef struct {
	VendorID   uuid.UUID `json:"vendor_id"`
	VendorName string    `json:"vendor_name"`
	OrgName    string    `json:"org_name"`
	StartedAt  time.Time `json:"started_at"`
	ExpiresAt  time.Time `json:"expires_at"`
}

func (h *handler) buildMe(ctx context.Context, u db.User, acting *auth.Acting) (Me, error) {
	me := Me{ID: u.ID, Email: u.Email, Name: u.Name, IsSuperAdmin: u.IsSuperAdmin, Orgs: []OrgRef{}}
	if !u.IsSuperAdmin {
		orgs, err := h.orgsForUser(ctx, u.ID)
		me.Orgs = orgs
		return me, err
	}
	if acting == nil {
		return me, nil
	}
	v, err := h.q.GetVendor(ctx, acting.VendorID)
	if err != nil {
		return me, err
	}
	org, err := h.q.GetOrganization(ctx, v.OrgID)
	if err != nil {
		return me, err
	}
	me.Orgs = []OrgRef{{ID: org.ID, Name: org.Name, Role: RoleOwner,
		Vendors: []VendorRef{{ID: v.ID, Name: v.Name, Slug: v.Slug, Active: v.Active, Currency: v.Currency}}}}
	me.Acting = &ActingRef{VendorID: v.ID, VendorName: v.Name, OrgName: org.Name,
		StartedAt: acting.StartedAt, ExpiresAt: acting.ExpiresAt()}
	return me, nil
}

// orgsForUser lists the organizations a user belongs to, each with its vendors.
func (h *handler) orgsForUser(ctx context.Context, userID uuid.UUID) ([]OrgRef, error) {
	orgs := []OrgRef{}
	ms, err := h.q.ListMembershipsForUser(ctx, userID)
	if err != nil {
		return orgs, err
	}
	vs, err := h.q.ListVendorsForUser(ctx, userID)
	if err != nil {
		return orgs, err
	}
	// Both lists are ordered by org name; an org with no vendor yet still shows.
	i := 0
	for _, m := range ms {
		o := OrgRef{ID: m.OrgID, Name: m.OrgName, Role: m.Role, Vendors: []VendorRef{}}
		for ; i < len(vs) && vs[i].OrgID == m.OrgID; i++ {
			o.Vendors = append(o.Vendors, VendorRef{ID: vs[i].ID, Name: vs[i].Name, Slug: vs[i].Slug, Active: vs[i].Active, Currency: vs[i].Currency})
		}
		orgs = append(orgs, o)
	}
	return orgs, nil
}

func (h *handler) me(c echo.Context) error {
	var acting *auth.Acting
	if a, ok := auth.CurrentActing(c); ok {
		acting = &a
	}
	me, err := h.buildMe(c.Request().Context(), currentUser(c), acting)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, me)
}

// VendorDetail is the vendor a vendor screen works in, with the caller's role.
type VendorDetail struct {
	db.Vendor
	OrgName  string           `json:"org_name"`
	Role     string           `json:"role"` // owner | staff (a super admin acting: owner)
	ShipFrom *address.Address `json:"ship_from"`
}

func (h *handler) getVendor(c echo.Context) error {
	d, err := h.vendorDetail(c)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, d)
}

func (h *handler) vendorDetail(c echo.Context) (VendorDetail, error) {
	v := currentVendor(c)
	org, err := h.q.GetOrganization(c.Request().Context(), v.OrgID)
	if err != nil {
		return VendorDetail{}, err
	}
	out := VendorDetail{Vendor: v, OrgName: org.Name, Role: c.Get(ctxOrgRole).(string)}
	if v.ShipFromAddressID.Valid {
		a, err := h.q.GetAddress(c.Request().Context(), v.ShipFromAddressID.UUID)
		if err != nil {
			return VendorDetail{}, fmt.Errorf("ship-from address: %w", err)
		}
		sf := address.FromRow(a)
		out.ShipFrom = &sf
	}
	return out, nil
}

// ── Orders ───────────────────────────────────────────────────────────

func optional(s string) *string {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil
	}
	return &s
}

// statusCounts turns per-status rows into the counts map, with every status
// present and "all" as the total.
func statusCounts(rows []statusCount) map[string]int32 {
	out := map[string]int32{"all": 0, StatusPending: 0, StatusOutForDelivery: 0, StatusCollected: 0, StatusCancelled: 0}
	for _, r := range rows {
		out[r.Status] = r.N
		out["all"] += r.N
	}
	return out
}

type statusCount struct {
	Status string
	N      int32
}

type OrderDetail struct {
	ID              uuid.UUID          `json:"id"`
	Number          string             `json:"number"`
	Status          string             `json:"status"`
	NextStatuses    []string           `json:"next_statuses"`
	VendorID        uuid.UUID          `json:"vendor_id"`
	VendorName      string             `json:"vendor_name"`
	CustomerName    string             `json:"customer_name"`
	Email           *string            `json:"email"`
	Phone           *string            `json:"phone"`
	ShippingAddress json.RawMessage    `json:"shipping_address"`
	BillingAddress  json.RawMessage    `json:"billing_address"`
	Note            string             `json:"note"`
	CouponCode      *string            `json:"coupon_code"`
	ShippingMethod  string             `json:"shipping_method"`
	DeliveryArea    *string            `json:"delivery_area"` // nil: the fee did not depend on it
	Currency        string             `json:"currency"`      // the order's, not the vendor's current one
	SubtotalCents   int64              `json:"subtotal_cents"`
	DiscountCents   int64              `json:"discount_cents"`
	ShippingCents   int64              `json:"shipping_cents"` // this vendor's share
	TotalCents      int64              `json:"total_cents"`
	CommissionCents int64              `json:"commission_cents"`
	CreatedAt       time.Time          `json:"created_at"`
	UpdatedAt       time.Time          `json:"updated_at"`
	Tracking        *shipping.Tracking `json:"tracking"` // nil: no tracking number
	Items           []OrderLine        `json:"items"`
	Timeline        []TimelineEntry    `json:"timeline"` // newest first
	// CustomerHistory is a hint: a guest can type anyone's email or phone.
	CustomerHistory db.GetCustomerHistoryRow `json:"customer_history"`
}

type OrderLine struct {
	ID             uuid.UUID `json:"id"`
	Title          string    `json:"title"`
	SKU            string    `json:"sku"`
	Size           string    `json:"size"`
	Color          string    `json:"color"`
	ImageURL       string    `json:"image_url"`
	UnitPriceCents int64     `json:"unit_price_cents"`
	Quantity       int32     `json:"quantity"`
	LineTotalCents int64     `json:"line_total_cents"`
}

// loadOrder reads one of the current vendor's orders as the caller may see it.
func (h *handler) loadOrder(c echo.Context, q *db.Queries, id uuid.UUID) (OrderDetail, error) {
	ctx := c.Request().Context()
	o, err := q.GetAdminVendorOrder(ctx, db.GetAdminVendorOrderParams{ID: id, VendorID: currentVendor(c).ID})
	if err != nil {
		return OrderDetail{}, err
	}
	items, err := q.ListVendorOrderItems(ctx, id)
	if err != nil {
		return OrderDetail{}, err
	}
	tracking, err := shipping.NewTracking(o.TrackingCarrier, o.TrackingNumber, o.Tracking)
	if err != nil {
		return OrderDetail{}, err
	}
	d := OrderDetail{
		ID: o.ID, Number: o.Number, Status: o.Status, NextStatuses: transitions[o.Status],
		VendorID: o.VendorID, VendorName: o.VendorName,
		CustomerName: o.CustomerName, Email: o.Email, Phone: o.Phone,
		ShippingAddress: o.ShippingAddress, BillingAddress: o.BillingAddress, Note: o.Note, CouponCode: o.CouponCode,
		ShippingMethod: o.ShippingMethod, DeliveryArea: o.DeliveryArea, Currency: o.Currency, ShippingCents: o.ShippingCents,
		SubtotalCents: o.SubtotalCents, DiscountCents: o.DiscountCents, TotalCents: o.TotalCents,
		CommissionCents: o.CommissionCents, CreatedAt: o.CreatedAt, UpdatedAt: o.UpdatedAt, Tracking: tracking,
		Items: make([]OrderLine, 0, len(items)),
	}
	if d.NextStatuses == nil {
		d.NextStatuses = []string{}
	}
	for _, it := range items {
		d.Items = append(d.Items, OrderLine{
			ID: it.ID, Title: it.Title, SKU: it.Sku, Size: it.Size, Color: it.Color, ImageURL: it.ImageUrl,
			UnitPriceCents: it.UnitPriceCents, Quantity: it.Quantity,
			LineTotalCents: it.UnitPriceCents * int64(it.Quantity),
		})
	}
	if d.CustomerHistory, err = q.GetCustomerHistory(ctx, db.GetCustomerHistoryParams{
		VendorID: o.VendorID, OrderID: o.OrderID, UserID: o.UserID, Email: o.Email, Phone: phoneKey(deref(o.Phone)),
	}); err != nil {
		return OrderDetail{}, fmt.Errorf("customer history: %w", err)
	}
	d.Timeline, err = timeline(ctx, q, o, currentUser(c).IsSuperAdmin)
	return d, err
}

func orderID(c echo.Context) (uuid.UUID, error) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		return uuid.Nil, httpx.NotFound("Order not found.")
	}
	return id, nil
}

func (h *handler) getOrder(c echo.Context) error {
	id, err := orderID(c)
	if err != nil {
		return err
	}
	ctx := c.Request().Context()
	d, err := h.loadOrder(c, h.q, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Order not found.")
	}
	if err != nil {
		return err
	}
	if d.Tracking != nil && h.carriers.RefreshTracking(ctx, h.q, id) {
		if d, err = h.loadOrder(c, h.q, id); err != nil {
			return err
		}
	}
	return c.JSON(http.StatusOK, d)
}

// updateTracking sets or removes ("") the package's tracking number. The
// row is locked so it can't land on an order that is being finished.
func (h *handler) updateTracking(c echo.Context) error {
	id, err := orderID(c)
	if err != nil {
		return err
	}
	var req struct {
		Carrier        string `json:"carrier"`
		TrackingNumber string `json:"tracking_number"`
	}
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	if req.Carrier != shipping.CarrierUPS {
		return httpx.Validation(map[string]string{"carrier": "Unknown delivery company."})
	}
	set := db.SetTrackingNumberParams{ID: id}
	if n, ok := shipping.ParseTrackingNumber(req.TrackingNumber); ok {
		set.Carrier, set.Number = &req.Carrier, &n
	} else if n != "" {
		return httpx.Validation(map[string]string{"tracking_number": "Enter a UPS tracking number: 1Z and 16 letters or digits."})
	}
	ctx := c.Request().Context()
	tx, err := h.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin tracking tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := h.q.WithTx(tx)

	vo, err := q.LockVendorOrderForVendor(ctx, db.LockVendorOrderForVendorParams{ID: id, VendorID: currentVendor(c).ID})
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Order not found.")
	}
	if err != nil {
		return err
	}
	if len(transitions[vo.Status]) == 0 {
		return httpx.New(http.StatusConflict, "order_final", fmt.Sprintf("An order that is %s keeps its tracking number.", label(vo.Status)))
	}
	if err := q.SetTrackingNumber(ctx, set); err != nil {
		return fmt.Errorf("set tracking number: %w", err)
	}
	if was, now := deref(vo.TrackingNumber), deref(set.Number); was != now {
		if err := addEvent(c, q, id, eventTracking, was, now); err != nil {
			return err
		}
		if vo.Status == StatusOutForDelivery && now != "" { // the "on its way" email went out without this number
			if err := checkout.EnqueuePackageStatus(ctx, q, vo, vo.Status); err != nil {
				return err
			}
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit tracking tx: %w", err)
	}
	return h.getOrder(c) // asks the carrier about the new number
}

// updateOrder moves a vendor order to a new status. The row is locked first so
// two admins cannot both cancel (and double-restock) the same order.
func (h *handler) updateOrder(c echo.Context) error {
	id, err := orderID(c)
	if err != nil {
		return err
	}
	var req struct {
		Status string `json:"status"`
	}
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	ctx := c.Request().Context()
	vendorID := currentVendor(c).ID

	tx, err := h.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin order tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := h.q.WithTx(tx)

	vo, err := q.LockVendorOrderForVendor(ctx, db.LockVendorOrderForVendorParams{ID: id, VendorID: vendorID})
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Order not found.")
	}
	if err != nil {
		return err
	}
	if !canMove(vo.Status, req.Status) {
		return httpx.New(http.StatusConflict, "invalid_transition",
			fmt.Sprintf("An order that is %s cannot be marked %s.", label(vo.Status), label(req.Status)))
	}
	if req.Status == StatusCancelled {
		lines, err := q.ListVendorOrderRestock(ctx, id)
		if err != nil {
			return err
		}
		for _, l := range lines { // sorted by variant_id: same lock order as checkout
			if err := q.RestockVariant(ctx, db.RestockVariantParams{ID: l.VariantID.UUID, Qty: l.Quantity}); err != nil {
				return fmt.Errorf("restock: %w", err)
			}
		}
	}
	if _, err := q.UpdateVendorOrderStatus(ctx, db.UpdateVendorOrderStatusParams{ID: id, Status: req.Status}); err != nil {
		return err
	}
	if err := addEvent(c, q, id, eventStatus, vo.Status, req.Status); err != nil {
		return err
	}
	if req.Status != StatusCollected { // the shopper was at the door
		if err := checkout.EnqueuePackageStatus(ctx, q, vo, req.Status); err != nil {
			return err
		}
	}
	d, err := h.loadOrder(c, q, id)
	if err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit order tx: %w", err)
	}
	return c.JSON(http.StatusOK, d)
}

func label(status string) string {
	switch status {
	case StatusOutForDelivery:
		return "out for delivery"
	case "":
		return "(empty)"
	}
	return status
}
