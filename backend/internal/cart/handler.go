package cart

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/mail"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/labstack/echo/v4"
)

const (
	maxLineQuantity = 99
	maxNoteLength   = 500
)

type handler struct {
	pool *pgxpool.Pool
	q    *db.Queries
	now  func() time.Time
}

// Register mounts the cart routes under /store.
func Register(g *echo.Group, d app.Deps) {
	h := &handler{pool: d.Pool, q: d.Q, now: time.Now}
	g.GET("/cart", h.get)
	g.POST("/cart/items", h.addItem)
	g.PATCH("/cart/items/:id", h.updateItem)
	g.DELETE("/cart/items/:id", h.removeItem)
	g.POST("/cart/coupon", h.applyCoupon)
	g.DELETE("/cart/coupon", h.removeCoupon)
	g.PATCH("/cart/customer", h.updateCustomer)
}

// ── Requests ───────────────────────────────────────────────────────

type addItemRequest struct {
	VariantID uuid.UUID `json:"variant_id"`
	Quantity  int       `json:"quantity"`
}

type updateItemRequest struct {
	Quantity int `json:"quantity"`
}

type couponRequest struct {
	Code string `json:"code"`
}

type customerRequest struct {
	Email   *string  `json:"email"`
	Phone   *string  `json:"phone"`
	Name    *string  `json:"name"`
	Address *Address `json:"address"`
	Note    *string  `json:"note"`
}

// ── Handlers ───────────────────────────────────────────────────────

func (h *handler) get(c echo.Context) error {
	ctx := c.Request().Context()
	raw := c.Request().Header.Get(TokenHeader)
	dbCart, err := FindByToken(ctx, h.q, raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return c.JSON(http.StatusOK, EmptyView())
	}
	if err != nil {
		return fmt.Errorf("find cart: %w", err)
	}
	view, _, err := Load(ctx, h.q, dbCart, h.now())
	if err != nil {
		return err
	}
	c.Response().Header().Set(TokenHeader, raw)
	return c.JSON(http.StatusOK, view)
}

func (h *handler) addItem(c echo.Context) error {
	var req addItemRequest
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	fields := map[string]string{}
	if req.VariantID == uuid.Nil {
		fields["variant_id"] = "Choose a size."
	}
	if msg := quantityProblem(req.Quantity); msg != "" {
		fields["quantity"] = msg
	}
	if len(fields) > 0 {
		return httpx.Validation(fields)
	}

	return h.mutate(c, true, func(ctx context.Context, tc *txCart) error {
		v, err := tc.q.GetVariantForCart(ctx, req.VariantID)
		if errors.Is(err, pgx.ErrNoRows) {
			return httpx.NotFound("Product not found.")
		}
		if err != nil {
			return fmt.Errorf("get variant: %w", err)
		}
		if !purchasable(v) {
			return tc.conflict(ctx, ErrUnavailable, fmt.Sprintf("%s (%s) is unavailable.", v.Title, v.Size))
		}

		qty := req.Quantity
		existing, err := tc.q.GetCartItemByVariant(ctx, db.GetCartItemByVariantParams{CartID: tc.cart.ID, VariantID: v.ID})
		switch {
		case err == nil:
			qty += int(existing.Quantity)
		case !errors.Is(err, pgx.ErrNoRows):
			return fmt.Errorf("get cart item: %w", err)
		}
		if qty > int(v.Stock) {
			return tc.conflict(ctx, ErrInsufficientStock, stockMessage(v))
		}
		if qty > maxLineQuantity {
			return httpx.Validation(map[string]string{"quantity": fmt.Sprintf("You can add at most %d of an item.", maxLineQuantity)})
		}
		if _, err := tc.q.UpsertCartItem(ctx, db.UpsertCartItemParams{
			CartID: tc.cart.ID, VariantID: v.ID, Quantity: int32(qty),
		}); err != nil {
			return fmt.Errorf("upsert cart item: %w", err)
		}
		return nil
	})
}

func (h *handler) updateItem(c echo.Context) error {
	var req updateItemRequest
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	if msg := quantityProblem(req.Quantity); msg != "" {
		return httpx.Validation(map[string]string{"quantity": msg})
	}
	itemID, ok := parseItemID(c)

	return h.mutate(c, false, func(ctx context.Context, tc *txCart) error {
		if !ok {
			return errItemNotFound
		}
		item, err := tc.q.GetCartItem(ctx, db.GetCartItemParams{ID: itemID, CartID: tc.cart.ID})
		if errors.Is(err, pgx.ErrNoRows) {
			return errItemNotFound
		}
		if err != nil {
			return fmt.Errorf("get cart item: %w", err)
		}
		v, err := tc.q.GetVariantForCart(ctx, item.VariantID)
		if err != nil {
			return fmt.Errorf("get variant: %w", err)
		}
		if !purchasable(v) {
			return tc.conflict(ctx, ErrUnavailable, fmt.Sprintf("%s (%s) is unavailable.", v.Title, v.Size))
		}
		if req.Quantity > int(v.Stock) {
			return tc.conflict(ctx, ErrInsufficientStock, stockMessage(v))
		}
		if _, err := tc.q.SetCartItemQuantity(ctx, db.SetCartItemQuantityParams{
			ID: item.ID, CartID: tc.cart.ID, Quantity: int32(req.Quantity),
		}); err != nil {
			return fmt.Errorf("set cart item quantity: %w", err)
		}
		return nil
	})
}

func (h *handler) removeItem(c echo.Context) error {
	itemID, ok := parseItemID(c)
	return h.mutate(c, false, func(ctx context.Context, tc *txCart) error {
		if !ok {
			return errItemNotFound
		}
		n, err := tc.q.DeleteCartItem(ctx, db.DeleteCartItemParams{ID: itemID, CartID: tc.cart.ID})
		if err != nil {
			return fmt.Errorf("delete cart item: %w", err)
		}
		if n == 0 {
			return errItemNotFound
		}
		return nil
	})
}

func (h *handler) applyCoupon(c echo.Context) error {
	var req couponRequest
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	code := strings.TrimSpace(req.Code)

	return h.mutate(c, false, func(ctx context.Context, tc *txCart) error {
		if code == "" {
			return tc.couponError(ctx, ErrCouponInvalid, "Enter a coupon code.")
		}
		cp, err := tc.q.GetCouponByCode(ctx, code) // citext: case-insensitive
		if errors.Is(err, pgx.ErrNoRows) {
			return tc.couponError(ctx, ErrCouponInvalid, fmt.Sprintf("Coupon %s is not valid.", strings.ToUpper(code)))
		}
		if err != nil {
			return fmt.Errorf("get coupon: %w", err)
		}
		current, _, err := Load(ctx, tc.q, tc.cart, tc.now)
		if err != nil {
			return err
		}
		if p := CheckCoupon(cp, current.Totals.Subtotal, tc.now); p != nil {
			return tc.couponError(ctx, p.Code, p.Message)
		}
		if err := tc.q.SetCartCoupon(ctx, db.SetCartCouponParams{
			ID: tc.cart.ID, CouponID: uuid.NullUUID{UUID: cp.ID, Valid: true},
		}); err != nil {
			return fmt.Errorf("set cart coupon: %w", err)
		}
		return nil
	})
}

func (h *handler) removeCoupon(c echo.Context) error {
	return h.mutate(c, false, func(ctx context.Context, tc *txCart) error {
		if err := tc.q.SetCartCoupon(ctx, db.SetCartCouponParams{ID: tc.cart.ID}); err != nil {
			return fmt.Errorf("clear cart coupon: %w", err)
		}
		return nil
	})
}

func (h *handler) updateCustomer(c echo.Context) error {
	var req customerRequest
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	if fields := req.validate(); len(fields) > 0 {
		return httpx.Validation(fields)
	}

	return h.mutate(c, false, func(ctx context.Context, tc *txCart) error {
		var cust Customer
		if len(tc.cart.Customer) > 0 {
			if err := json.Unmarshal(tc.cart.Customer, &cust); err != nil {
				return fmt.Errorf("decode cart customer: %w", err)
			}
		}
		req.mergeInto(&cust)
		raw, err := json.Marshal(cust)
		if err != nil {
			return fmt.Errorf("encode cart customer: %w", err)
		}
		if err := tc.q.SetCartCustomer(ctx, db.SetCartCustomerParams{ID: tc.cart.ID, Customer: raw}); err != nil {
			return fmt.Errorf("set cart customer: %w", err)
		}
		return nil
	})
}

// ── Transaction plumbing ───────────────────────────────────────────

var (
	errCartNotFound = httpx.New(http.StatusNotFound, "cart_not_found", "Your cart could not be found.")
	errItemNotFound = httpx.NotFound("That item is not in your cart.")
)

// txCart is the locked cart a mutation works on, with tx-bound queries.
type txCart struct {
	q     *db.Queries
	cart  db.Cart
	isNew bool
	now   time.Time
}

// conflict builds a 409 carrying the cart as it currently stands, so the
// client can resync. Call it before making any change in the transaction.
func (tc *txCart) conflict(ctx context.Context, code, message string) error {
	return tc.errorWithCart(ctx, http.StatusConflict, code, message)
}

// couponError builds a 422 for a coupon that cannot be attached.
func (tc *txCart) couponError(ctx context.Context, code, message string) error {
	return tc.errorWithCart(ctx, http.StatusUnprocessableEntity, code, message)
}

func (tc *txCart) errorWithCart(ctx context.Context, status int, code, message string) error {
	e := httpx.New(status, code, message)
	if tc.isNew {
		e.Cart = EmptyView() // the new cart is rolled back
		return e
	}
	view, _, err := Load(ctx, tc.q, tc.cart, tc.now)
	if err != nil {
		return err
	}
	e.Cart = view
	return e
}

// mutate runs fn on the request's cart inside one transaction: lock the cart,
// apply fn, bump the version, reload through the calculator, commit, respond.
// With create, a missing or unknown token gets a new guest cart; otherwise it
// is a 404 cart_not_found. Any error from fn rolls everything back.
func (h *handler) mutate(c echo.Context, create bool, fn func(context.Context, *txCart) error) error {
	ctx := c.Request().Context()
	raw := c.Request().Header.Get(TokenHeader)

	tx, err := h.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin cart tx: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := h.q.WithTx(tx)

	tc := &txCart{q: q, now: h.now()}
	found, err := FindByToken(ctx, q, raw)
	switch {
	case err == nil:
		if tc.cart, err = q.LockCart(ctx, found.ID); err != nil {
			return fmt.Errorf("lock cart: %w", err)
		}
	case errors.Is(err, pgx.ErrNoRows) && create:
		var hash []byte
		if raw, hash, err = NewToken(); err != nil {
			return err
		}
		if tc.cart, err = q.CreateGuestCart(ctx, hash); err != nil {
			return fmt.Errorf("create cart: %w", err)
		}
		tc.isNew = true
	case errors.Is(err, pgx.ErrNoRows):
		return errCartNotFound
	default:
		return fmt.Errorf("find cart: %w", err)
	}

	if err := fn(ctx, tc); err != nil {
		return err
	}
	if !tc.isNew {
		if _, err := q.BumpCartVersion(ctx, tc.cart.ID); err != nil {
			return fmt.Errorf("bump cart version: %w", err)
		}
	}
	fresh, err := q.LockCart(ctx, tc.cart.ID) // re-read coupon/customer/version
	if err != nil {
		return fmt.Errorf("reload cart: %w", err)
	}
	view, _, err := Load(ctx, q, fresh, tc.now)
	if err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit cart tx: %w", err)
	}
	c.Response().Header().Set(TokenHeader, raw)
	return c.JSON(http.StatusOK, view)
}

// ── Helpers ────────────────────────────────────────────────────────

func purchasable(v db.GetVariantForCartRow) bool {
	return v.ProductStatus == "active" && v.VendorActive && v.Stock > 0
}

func stockMessage(v db.GetVariantForCartRow) string {
	return StockMessage(v.Stock, v.Title, v.Size)
}

func quantityProblem(q int) string {
	switch {
	case q < 1:
		return "Quantity must be at least 1."
	case q > maxLineQuantity:
		return fmt.Sprintf("Quantity can be at most %d.", maxLineQuantity)
	}
	return ""
}

func parseItemID(c echo.Context) (uuid.UUID, bool) {
	id, err := uuid.Parse(c.Param("id"))
	return id, err == nil
}

func (r *customerRequest) validate() map[string]string {
	fields := map[string]string{}
	if r.Email != nil {
		if e := strings.TrimSpace(*r.Email); e != "" && !validEmail(e) {
			fields["email"] = "Enter a valid email address."
		}
	}
	if r.Note != nil && utf8.RuneCountInString(strings.TrimSpace(*r.Note)) > maxNoteLength {
		fields["note"] = fmt.Sprintf("Note must be at most %d characters.", maxNoteLength)
	}
	return fields
}

// mergeInto copies the provided fields onto cust; omitted fields are kept and
// empty strings clear a field.
func (r *customerRequest) mergeInto(cust *Customer) {
	set := func(dst *string, src *string) {
		if src != nil {
			*dst = strings.TrimSpace(*src)
		}
	}
	set(&cust.Email, r.Email)
	set(&cust.Phone, r.Phone)
	set(&cust.Name, r.Name)
	set(&cust.Note, r.Note)
	if r.Address != nil {
		a := Address{
			Line1:      strings.TrimSpace(r.Address.Line1),
			City:       strings.TrimSpace(r.Address.City),
			PostalCode: strings.TrimSpace(r.Address.PostalCode),
		}
		if a == (Address{}) {
			cust.Address = nil
		} else {
			cust.Address = &a
		}
	}
}

func validEmail(s string) bool {
	a, err := mail.ParseAddress(s)
	return err == nil && a.Address == s && a.Name == "" && strings.Contains(s[strings.LastIndex(s, "@")+1:], ".")
}
