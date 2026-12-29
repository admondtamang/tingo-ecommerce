// Package checkout turns a cart into an order in one transaction.
package checkout

import (
	"context"
	"crypto/subtle"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/apiclient"
	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/auth"
	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/admondtamang/simple-ecommerce/backend/internal/shipping"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/labstack/echo/v4"
)

type handler struct {
	svc      *Service
	q        *db.Queries
	carriers *shipping.Carriers
}

// Register mounts this module's routes under /store.
func Register(g *echo.Group, d app.Deps, carriers *shipping.Carriers) {
	RegisterAPI(g, d, carriers)
	g.GET("/account/orders", (&handler{q: d.Q}).accountOrders, auth.RequireUser)
}

// RegisterAPI mounts what other websites can use too (/v1): no accounts.
func RegisterAPI(g *echo.Group, d app.Deps, carriers *shipping.Carriers) {
	h := &handler{svc: NewService(d, carriers), q: d.Q, carriers: carriers}
	g.POST("/checkout", h.checkout)
	g.GET("/orders/:number", h.getOrder)
}

// POST /store/checkout, /v1/checkout
func (h *handler) checkout(c echo.Context) error {
	var req Request
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	if !apiclient.Is(c) { // orders of other websites link to those (api_clients.order_url)
		req.Site = c.Request().Header.Get(echo.HeaderOrigin) // only allowed origins get past server.sameOrigin
	}
	req.AllowOrder = apiclient.AllowOrder(c)
	order, err := h.svc.Place(c.Request().Context(), cart.OwnerOf(c), req)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusCreated, order)
}

// GET /store/orders/:number?key=<access_key>, /v1/orders/:number (key in the
// Order-Key header). The signed-in customer who placed the order needs no key.
func (h *handler) getOrder(c echo.Context) error {
	uid, _ := auth.UserID(c)
	ctx := c.Request().Context()
	key := c.QueryParam("key")
	if apiclient.Is(c) {
		key = c.Request().Header.Get(apiclient.OrderKeyHeader)
	}
	o, err := findOrder(ctx, h.q, c.Param("number"), key, uid)
	if err != nil {
		return err
	}
	h.carriers.RefreshTracking(ctx, h.q, o.ID)
	order, err := BuildOrder(ctx, h.q, o)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, order)
}

// findOrder returns the order only when key is its access key, or when it
// belongs to userID. Unknown numbers and wrong keys look the same to the caller.
func findOrder(ctx context.Context, q *db.Queries, number, key string, userID uuid.UUID) (db.Order, error) {
	notFound := httpx.NotFound("Order not found.")
	o, err := q.GetOrderByNumber(ctx, number)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return db.Order{}, fmt.Errorf("get order: %w", err)
	}
	stored := o.AccessKeyHash
	if stored == nil {
		stored = make([]byte, 32) // compare anyway: same work for unknown numbers
	}
	match := subtle.ConstantTimeCompare(hashAccessKey(key), stored) == 1
	owned := err == nil && userID != uuid.Nil && o.UserID.Valid && o.UserID.UUID == userID
	if err != nil || ((key == "" || !match) && !owned) {
		return db.Order{}, notFound
	}
	return o, nil
}

// AccountOrder is one row of a customer's order history (web/lib/types.ts AccountOrder).
type AccountOrder struct {
	Number    string    `json:"number"`
	Total     int64     `json:"total"`
	Currency  string    `json:"currency"`
	ItemCount int32     `json:"item_count"`
	Statuses  []string  `json:"statuses"` // distinct statuses of its vendor packages
	CreatedAt time.Time `json:"created_at"`
}

// GET /store/account/orders?page=&per_page=&sort= — the signed-in customer's orders.
func (h *handler) accountOrders(c echo.Context) error {
	l, err := httpx.ParseList(c, httpx.ListSpec{Sorts: []string{"created_at"}, DefaultSort: "-created_at", PerPage: 24})
	if err != nil {
		return err
	}
	id, _ := auth.UserID(c)
	uid := uuid.NullUUID{UUID: id, Valid: true}
	total, err := h.q.CountUserOrders(c.Request().Context(), uid)
	if err != nil {
		return fmt.Errorf("count user orders: %w", err)
	}
	rows, err := h.q.ListUserOrders(c.Request().Context(), db.ListUserOrdersParams{UserID: uid, Sort: l.Sort, Lim: l.Limit(), Off: l.Offset()})
	if err != nil {
		return fmt.Errorf("list user orders: %w", err)
	}
	out := make([]AccountOrder, 0, len(rows))
	for _, r := range rows {
		out = append(out, AccountOrder{Number: r.Number, Total: r.TotalCents, Currency: r.Currency, ItemCount: r.ItemCount, Statuses: r.Statuses, CreatedAt: r.CreatedAt})
	}
	return c.JSON(http.StatusOK, httpx.NewListResponse(l, out, total))
}
