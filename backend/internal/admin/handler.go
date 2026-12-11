// Package admin serves the back office. Every query is scoped to an
// organization the caller may access (super admins: any; others: their
// memberships): vendor orders, catalog editing and members. Super admins also
// get /admin/platform: organizations, vendors, coupons and categories.
package admin

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/auth"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/labstack/echo/v4"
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
	devLogin bool
	now      func() time.Time
}

// Register mounts /admin. Sign-in itself is /auth/login (shared with the
// store); /admin/dev-login is the password-less test picker (DEV_LOGIN only).
func Register(g *echo.Group, d app.Deps, sess *auth.Sessions) {
	h := &handler{pool: d.Pool, q: d.Q, sess: sess, log: d.Log, devLogin: d.Cfg.DevLogin, now: time.Now}

	g.GET("/dev-login", h.devUsers)
	g.POST("/dev-login", h.devSignIn)

	adm := g.Group("", auth.RequireUser, h.requireAdmin)
	adm.GET("/me", h.me)
	adm.GET("/categories", h.listCategories)

	org := adm.Group("/orgs/:org", h.requireOrg)
	org.GET("/orders", h.listOrders)
	org.GET("/orders/:id", h.getOrder)
	org.PATCH("/orders/:id", h.updateOrder)
	org.GET("/vendors", h.listVendors)
	org.GET("/products", h.listProducts)
	org.POST("/products", h.createProduct)
	org.GET("/products/:id", h.getProduct)
	org.PUT("/products/:id", h.updateProduct)
	org.DELETE("/products/:id", h.archiveProduct)
	org.GET("/members", h.listMembers)
	org.POST("/members", h.addMember, h.requireOwner)
	org.PATCH("/members/:user", h.updateMember, h.requireOwner)
	org.DELETE("/members/:user", h.removeMember, h.requireOwner)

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
	me, err := h.buildMe(ctx, u)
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
	ctxOrg     = "admin.org"
	ctxOrgRole = "admin.org_role"
)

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

func (h *handler) requireSuperAdmin(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		if !currentUser(c).IsSuperAdmin {
			return httpx.NotFound("Not found.")
		}
		return next(c)
	}
}

// requireOwner allows org owners and super admins (staff may not manage members).
func (h *handler) requireOwner(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		if r := c.Get(ctxOrgRole).(string); r != "owner" && r != "super_admin" {
			return forbidden("Only organization owners can manage members.")
		}
		return next(c)
	}
}

// requireOrg checks the :org path param against the caller's access. An org the
// caller cannot see answers 404, the same as one that does not exist.
func (h *handler) requireOrg(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		u := currentUser(c)
		orgID, err := uuid.Parse(c.Param("org"))
		if err != nil {
			return httpx.NotFound("Organization not found.")
		}
		ctx := c.Request().Context()
		role := "super_admin"
		if !u.IsSuperAdmin {
			m, err := h.q.GetMembership(ctx, db.GetMembershipParams{OrgID: orgID, UserID: u.ID})
			if err != nil {
				if errors.Is(err, pgx.ErrNoRows) {
					return httpx.NotFound("Organization not found.")
				}
				return err
			}
			role = m.Role
		}
		if _, err := h.q.GetOrganization(ctx, orgID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return httpx.NotFound("Organization not found.")
			}
			return err
		}
		c.Set(ctxOrg, orgID)
		c.Set(ctxOrgRole, role)
		return next(c)
	}
}

type OrgRef struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
	Role string    `json:"role"` // super_admin | owner | staff
}

type Me struct {
	ID           uuid.UUID `json:"id"`
	Email        string    `json:"email"`
	Name         string    `json:"name"`
	IsSuperAdmin bool      `json:"is_super_admin"`
	Orgs         []OrgRef  `json:"orgs"`
}

func (h *handler) buildMe(ctx context.Context, u db.User) (Me, error) {
	me := Me{ID: u.ID, Email: u.Email, Name: u.Name, IsSuperAdmin: u.IsSuperAdmin, Orgs: []OrgRef{}}
	if u.IsSuperAdmin {
		orgs, err := h.q.ListOrganizations(ctx)
		if err != nil {
			return me, err
		}
		for _, o := range orgs {
			me.Orgs = append(me.Orgs, OrgRef{ID: o.ID, Name: o.Name, Role: "super_admin"})
		}
		return me, nil
	}
	ms, err := h.q.ListMembershipsForUser(ctx, u.ID)
	if err != nil {
		return me, err
	}
	for _, m := range ms {
		me.Orgs = append(me.Orgs, OrgRef{ID: m.OrgID, Name: m.OrgName, Role: m.Role})
	}
	return me, nil
}

func (h *handler) me(c echo.Context) error {
	me, err := h.buildMe(c.Request().Context(), currentUser(c))
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, me)
}

// ── Orders ───────────────────────────────────────────────────────────

type OrderList struct {
	Orders []db.ListAdminVendorOrdersRow `json:"orders"`
	Counts map[string]int32              `json:"counts"` // per status, plus "all"
}

func optional(s string) *string {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil
	}
	return &s
}

func (h *handler) listOrders(c echo.Context) error {
	ctx := c.Request().Context()
	orgID := c.Get(ctxOrg).(uuid.UUID)
	status := optional(c.QueryParam("status"))
	if status != nil && *status != StatusPending && *status != StatusOutForDelivery &&
		*status != StatusCollected && *status != StatusCancelled {
		return httpx.Validation(map[string]string{"status": "Unknown status."})
	}
	page, _ := strconv.Atoi(c.QueryParam("page"))
	if page < 1 {
		page = 1
	}
	const perPage = 50
	rows, err := h.q.ListAdminVendorOrders(ctx, db.ListAdminVendorOrdersParams{
		OrgID: orgID, Status: status, Q: optional(c.QueryParam("q")),
		Lim: perPage, Off: int32((page - 1) * perPage),
	})
	if err != nil {
		return err
	}
	counts, err := h.q.CountAdminVendorOrdersByStatus(ctx, orgID)
	if err != nil {
		return err
	}
	out := OrderList{Orders: rows, Counts: map[string]int32{
		"all": 0, StatusPending: 0, StatusOutForDelivery: 0, StatusCollected: 0, StatusCancelled: 0,
	}}
	for _, r := range counts {
		out.Counts[r.Status] = r.N
		out.Counts["all"] += r.N
	}
	return c.JSON(http.StatusOK, out)
}

type OrderDetail struct {
	ID              uuid.UUID       `json:"id"`
	Number          string          `json:"number"`
	Status          string          `json:"status"`
	NextStatuses    []string        `json:"next_statuses"`
	VendorID        uuid.UUID       `json:"vendor_id"`
	VendorName      string          `json:"vendor_name"`
	CustomerName    string          `json:"customer_name"`
	Email           *string         `json:"email"`
	Phone           *string         `json:"phone"`
	ShippingAddress json.RawMessage `json:"shipping_address"`
	Note            string          `json:"note"`
	CouponCode      *string         `json:"coupon_code"`
	SubtotalCents   int64           `json:"subtotal_cents"`
	DiscountCents   int64           `json:"discount_cents"`
	TotalCents      int64           `json:"total_cents"`
	CommissionCents int64           `json:"commission_cents"`
	CreatedAt       time.Time       `json:"created_at"`
	UpdatedAt       time.Time       `json:"updated_at"`
	Items           []OrderLine     `json:"items"`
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

func (h *handler) loadOrder(ctx context.Context, q *db.Queries, orgID, id uuid.UUID) (OrderDetail, error) {
	o, err := q.GetAdminVendorOrder(ctx, db.GetAdminVendorOrderParams{ID: id, OrgID: orgID})
	if err != nil {
		return OrderDetail{}, err
	}
	items, err := q.ListVendorOrderItems(ctx, id)
	if err != nil {
		return OrderDetail{}, err
	}
	d := OrderDetail{
		ID: o.ID, Number: o.Number, Status: o.Status, NextStatuses: transitions[o.Status],
		VendorID: o.VendorID, VendorName: o.VendorName,
		CustomerName: o.CustomerName, Email: o.Email, Phone: o.Phone,
		ShippingAddress: o.ShippingAddress, Note: o.Note, CouponCode: o.CouponCode,
		SubtotalCents: o.SubtotalCents, DiscountCents: o.DiscountCents, TotalCents: o.TotalCents,
		CommissionCents: o.CommissionCents, CreatedAt: o.CreatedAt, UpdatedAt: o.UpdatedAt,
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
	return d, nil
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
	d, err := h.loadOrder(c.Request().Context(), h.q, c.Get(ctxOrg).(uuid.UUID), id)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Order not found.")
	}
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, d)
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
	orgID := c.Get(ctxOrg).(uuid.UUID)

	tx, err := h.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin order tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := h.q.WithTx(tx)

	vo, err := q.LockVendorOrderInOrg(ctx, db.LockVendorOrderInOrgParams{ID: id, OrgID: orgID})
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
	d, err := h.loadOrder(ctx, q, orgID, id)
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
