package address

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/auth"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
	"golang.org/x/time/rate"
)

// MaxPerUser caps a customer's address book.
const MaxPerUser = 20

type handler struct {
	d   app.Deps
	geo *Geocoder
}

// Register mounts the geocoder proxy and the address book under /store.
func Register(g *echo.Group, d app.Deps) {
	h := &handler{d: d, geo: NewGeocoder(d.Cfg.GeocoderURL)}
	limit := middleware.RateLimiterWithConfig(middleware.RateLimiterConfig{
		Store: middleware.NewRateLimiterMemoryStoreWithConfig(middleware.RateLimiterMemoryStoreConfig{
			Rate: rate.Every(2 * time.Second), Burst: 30, ExpiresIn: 10 * time.Minute,
		}),
		IdentifierExtractor: func(c echo.Context) (string, error) { return c.RealIP(), nil },
		DenyHandler: func(c echo.Context, _ string, _ error) error {
			return httpx.New(http.StatusTooManyRequests, "rate_limited", "Too many searches. Please wait a moment.")
		},
	})
	g.GET("/geo/autocomplete", h.autocomplete, limit)

	a := g.Group("/account/addresses", auth.RequireUser)
	a.GET("", h.list)
	a.POST("", h.create)
	a.PUT("/:id", h.update)
	a.DELETE("/:id", h.remove)
	a.POST("/:id/default", h.makeDefault)
}

// ── Autocomplete ───────────────────────────────────────────────────

// GET /store/geo/autocomplete?q=&country=&lang=
func (h *handler) autocomplete(c echo.Context) error {
	q := strings.Join(strings.Fields(c.QueryParam("q")), " ")
	country := strings.ToUpper(strings.TrimSpace(c.QueryParam("country")))
	lang := strings.ToLower(strings.TrimSpace(c.QueryParam("lang")))
	if country != "" && !ValidCountry(country) {
		return httpx.Validation(map[string]string{"country": "Unknown country code."})
	}
	switch lang {
	case "", "en", "de", "fr", "it", "default":
	default:
		lang = ""
	}
	if n := utf8.RuneCountInString(q); n < 3 || n > 200 {
		return c.JSON(http.StatusOK, map[string]any{"items": []Address{}, "enabled": h.geo.Enabled()})
	}
	items, err := h.geo.Search(c.Request().Context(), q, country, lang)
	if err != nil {
		h.d.Log.Warn("geocoder failed", "err", err)
		return httpx.New(http.StatusServiceUnavailable, "geocoder_unavailable",
			"Address search isn't available right now. Please type the address.")
	}
	return c.JSON(http.StatusOK, map[string]any{"items": items, "enabled": h.geo.Enabled()})
}

// ── Address book ───────────────────────────────────────────────────

// Saved is an address-book entry (SavedAddress in web/lib/types.ts).
type Saved struct {
	ID        uuid.UUID `json:"id"`
	Label     string    `json:"label"`
	Name      string    `json:"name"`
	Phone     string    `json:"phone"`
	IsDefault bool      `json:"is_default"`
	Address
	CreatedAt time.Time `json:"created_at"`
}

type savedRequest struct {
	Label string `json:"label"`
	Name  string `json:"name"`
	Phone string `json:"phone"`
	Address
	IsDefault bool `json:"is_default"`
}

func (r *savedRequest) normalize() {
	r.Label = strings.TrimSpace(r.Label)
	r.Name = strings.Join(strings.Fields(r.Name), " ")
	r.Phone = strings.TrimSpace(r.Phone)
	r.Address.Normalize()
}

func (r *savedRequest) validate() error {
	f := r.Address.Validate("")
	if f == nil {
		f = map[string]string{}
	}
	if utf8.RuneCountInString(r.Label) > 50 {
		f["label"] = "Must be at most 50 characters."
	}
	if utf8.RuneCountInString(r.Name) > 100 {
		f["name"] = "Must be at most 100 characters."
	}
	if utf8.RuneCountInString(r.Phone) > 30 {
		f["phone"] = "Must be at most 30 characters."
	}
	if len(f) > 0 {
		return httpx.Validation(f)
	}
	return nil
}

func toSaved(a db.Address) Saved {
	return Saved{
		ID: a.ID, Label: a.Label, Name: a.Name, Phone: a.Phone, IsDefault: a.IsDefault, CreatedAt: a.CreatedAt,
		Address: FromRow(a),
	}
}

// FromRow is the structured address stored in an addresses row.
func FromRow(a db.Address) Address {
	return Address{
		Line1: a.Line1, Line2: a.Line2, DependentLocality: a.DependentLocality, City: a.City, State: a.State,
		StateCode: a.StateCode, PostalCode: a.PostalCode, CountryCode: a.CountryCode, Lat: a.Lat, Lng: a.Lng,
		PlaceID: a.PlaceID, Provider: a.Provider, Formatted: a.Formatted,
	}
}

func (h *handler) listFor(ctx context.Context, q *db.Queries, uid uuid.UUID) (map[string]any, error) {
	rows, err := q.ListUserAddresses(ctx, uuid.NullUUID{UUID: uid, Valid: true})
	if err != nil {
		return nil, fmt.Errorf("list addresses: %w", err)
	}
	out := make([]Saved, len(rows))
	for i, r := range rows {
		out[i] = toSaved(r)
	}
	return map[string]any{"items": out}, nil
}

// GET /store/account/addresses
func (h *handler) list(c echo.Context) error {
	uid, _ := auth.UserID(c)
	out, err := h.listFor(c.Request().Context(), h.d.Q, uid)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, out)
}

// POST /store/account/addresses — the first address becomes the default.
func (h *handler) create(c echo.Context) error {
	uid, _ := auth.UserID(c)
	var req savedRequest
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	req.normalize()
	if err := req.validate(); err != nil {
		return err
	}
	var saved db.Address
	err := h.tx(c.Request().Context(), uid, func(ctx context.Context, q *db.Queries) error {
		n, err := q.CountUserAddresses(ctx, uuid.NullUUID{UUID: uid, Valid: true})
		if err != nil {
			return err
		}
		if n >= MaxPerUser {
			return httpx.New(http.StatusConflict, "address_limit",
				fmt.Sprintf("You can save up to %d addresses. Delete one first.", MaxPerUser))
		}
		def := req.IsDefault || n == 0
		if def {
			if err := q.ClearUserDefaultAddress(ctx, uuid.NullUUID{UUID: uid, Valid: true}); err != nil {
				return err
			}
		}
		a := req.Address
		saved, err = q.InsertAddress(ctx, db.InsertAddressParams{
			UserID: uuid.NullUUID{UUID: uid, Valid: true}, Label: req.Label, Name: req.Name, Phone: req.Phone,
			Line1: a.Line1, Line2: a.Line2, DependentLocality: a.DependentLocality, City: a.City, State: a.State,
			StateCode: a.StateCode, PostalCode: a.PostalCode, CountryCode: a.CountryCode, Lat: a.Lat, Lng: a.Lng,
			PlaceID: a.PlaceID, Provider: a.Provider, Formatted: a.Formatted, IsDefault: def,
		})
		return err
	})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusCreated, toSaved(saved))
}

// PUT /store/account/addresses/:id — replaces the address fields.
func (h *handler) update(c echo.Context) error {
	uid, _ := auth.UserID(c)
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		return notFound()
	}
	var req savedRequest
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	req.normalize()
	if err := req.validate(); err != nil {
		return err
	}
	a := req.Address
	saved, err := h.d.Q.UpdateUserAddress(c.Request().Context(), db.UpdateUserAddressParams{
		ID: id, UserID: uuid.NullUUID{UUID: uid, Valid: true}, Label: req.Label, Name: req.Name, Phone: req.Phone,
		Line1: a.Line1, Line2: a.Line2, DependentLocality: a.DependentLocality, City: a.City, State: a.State,
		StateCode: a.StateCode, PostalCode: a.PostalCode, CountryCode: a.CountryCode, Lat: a.Lat, Lng: a.Lng,
		PlaceID: a.PlaceID, Provider: a.Provider, Formatted: a.Formatted,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return notFound()
	}
	if err != nil {
		return fmt.Errorf("update address: %w", err)
	}
	return c.JSON(http.StatusOK, toSaved(saved))
}

// DELETE /store/account/addresses/:id — deleting the default promotes the oldest.
func (h *handler) remove(c echo.Context) error {
	uid, _ := auth.UserID(c)
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		return notFound()
	}
	err = h.tx(c.Request().Context(), uid, func(ctx context.Context, q *db.Queries) error {
		wasDefault, err := q.DeleteUserAddress(ctx, db.DeleteUserAddressParams{ID: id, UserID: uuid.NullUUID{UUID: uid, Valid: true}})
		if errors.Is(err, pgx.ErrNoRows) {
			return notFound()
		}
		if err != nil {
			return err
		}
		if wasDefault {
			return q.PromoteOldestUserAddress(ctx, uuid.NullUUID{UUID: uid, Valid: true})
		}
		return nil
	})
	if err != nil {
		return err
	}
	return c.NoContent(http.StatusNoContent)
}

// POST /store/account/addresses/:id/default — answers the whole list.
func (h *handler) makeDefault(c echo.Context) error {
	uid, _ := auth.UserID(c)
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		return notFound()
	}
	var out map[string]any
	err = h.tx(c.Request().Context(), uid, func(ctx context.Context, q *db.Queries) error {
		if err := q.ClearUserDefaultAddress(ctx, uuid.NullUUID{UUID: uid, Valid: true}); err != nil {
			return err
		}
		n, err := q.SetUserDefaultAddress(ctx, db.SetUserDefaultAddressParams{ID: id, UserID: uuid.NullUUID{UUID: uid, Valid: true}})
		if err != nil {
			return err
		}
		if n == 0 {
			return notFound()
		}
		out, err = h.listFor(ctx, q, uid)
		return err
	})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, out)
}

// tx runs fn in a transaction that first locks the user row, so concurrent
// address-book writes for one user (default flag, the 20 cap) serialize.
func (h *handler) tx(ctx context.Context, uid uuid.UUID, fn func(context.Context, *db.Queries) error) error {
	tx, err := h.d.Pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer func() { _ = tx.Rollback(context.WithoutCancel(ctx)) }()
	if _, err := tx.Exec(ctx, `SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, uid); err != nil {
		return fmt.Errorf("lock user: %w", err)
	}
	if err := fn(ctx, h.d.Q.WithTx(tx)); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func notFound() error { return httpx.NotFound("Address not found.") }

// SaveForUser adds a to the user's address book at checkout, inside the
// caller's transaction. It does nothing when the same address is already
// saved or the book is full (checkout must not fail over this).
func SaveForUser(ctx context.Context, tx pgx.Tx, q *db.Queries, uid uuid.UUID, name, phone string, a Address) error {
	if _, err := tx.Exec(ctx, `SELECT 1 FROM users WHERE id = $1 FOR UPDATE`, uid); err != nil {
		return fmt.Errorf("lock user: %w", err)
	}
	owner := uuid.NullUUID{UUID: uid, Valid: true}
	rows, err := q.ListUserAddresses(ctx, owner)
	if err != nil {
		return fmt.Errorf("list addresses: %w", err)
	}
	if len(rows) >= MaxPerUser {
		return nil
	}
	for _, r := range rows {
		if strings.EqualFold(FromRow(r).Format(), a.Format()) {
			return nil
		}
	}
	_, err = q.InsertAddress(ctx, db.InsertAddressParams{
		UserID: owner, Label: "", Name: name, Phone: phone,
		Line1: a.Line1, Line2: a.Line2, DependentLocality: a.DependentLocality, City: a.City, State: a.State,
		StateCode: a.StateCode, PostalCode: a.PostalCode, CountryCode: a.CountryCode, Lat: a.Lat, Lng: a.Lng,
		PlaceID: a.PlaceID, Provider: a.Provider, Formatted: a.Formatted, IsDefault: len(rows) == 0,
	})
	if err != nil {
		return fmt.Errorf("save address: %w", err)
	}
	return nil
}
