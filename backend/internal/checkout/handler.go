// Package checkout turns a cart into an order in one transaction.
package checkout

import (
	"context"
	"crypto/subtle"
	"errors"
	"fmt"
	"net/http"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/jackc/pgx/v5"
	"github.com/labstack/echo/v4"
)

type handler struct {
	svc *Service
	q   *db.Queries
}

// Register mounts this module's routes under /store.
func Register(g *echo.Group, d app.Deps) {
	h := &handler{svc: NewService(d), q: d.Q}
	g.POST("/checkout", h.checkout)
	g.GET("/orders/:number", h.getOrder)
}

// POST /store/checkout
func (h *handler) checkout(c echo.Context) error {
	var req Request
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	order, err := h.svc.Place(c.Request().Context(), c.Request().Header.Get(cart.TokenHeader), req)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusCreated, order)
}

// GET /store/orders/:number?key=<access_key>
func (h *handler) getOrder(c echo.Context) error {
	order, err := findOrder(c.Request().Context(), h.q, c.Param("number"), c.QueryParam("key"))
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, order)
}

// findOrder returns the order only when key is its access key. Unknown
// numbers and wrong keys look the same to the caller.
func findOrder(ctx context.Context, q *db.Queries, number, key string) (Order, error) {
	notFound := httpx.NotFound("Order not found.")
	o, err := q.GetOrderByNumber(ctx, number)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return Order{}, fmt.Errorf("get order: %w", err)
	}
	stored := o.AccessKeyHash
	if stored == nil {
		stored = make([]byte, 32) // compare anyway: same work for unknown numbers
	}
	match := subtle.ConstantTimeCompare(hashAccessKey(key), stored) == 1
	if err != nil || key == "" || !match {
		return Order{}, notFound
	}
	return BuildOrder(ctx, q, o)
}
