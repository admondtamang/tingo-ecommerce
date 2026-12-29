// Package apiclient lets other websites sell through /v1 (plan S): it checks
// their key and Origin and limits how much they can ask. The routes behind it
// are the store's own handlers.
package apiclient

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/jackc/pgx/v5"
	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
	"golang.org/x/time/rate"
)

const (
	// KeyHeader names the website. The key is public: it allows only what a shopper can do.
	KeyHeader = "Api-Key"
	// OrderKeyHeader carries an order's access key. A header, because addresses are logged.
	OrderKeyHeader = "Order-Key"

	// MaxOrdersPerMinute of one website, a safety stop: checkout counts them in
	// the database, so orders at the same moment can go a little over.
	MaxOrdersPerMinute = 60

	// Per visitor of a website, so that one person can't use up what the
	// others need. A website's own server counts as one visitor.
	requestsPerSecond = 10
	requestBurst      = 50
	ordersPerMinute   = 10

	ctxClient     = "api_client"
	ctxAllowOrder = "api_allow_order"
)

var keyRe = regexp.MustCompile(`^tingo_[0-9a-f]{32}$`)

// NewKey returns a random website key.
func NewKey() (string, error) {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", fmt.Errorf("api key: %w", err)
	}
	return "tingo_" + hex.EncodeToString(b), nil
}

// Is reports whether a request is for /v1. Those carry no session: the
// cookie, Origin and CORS rules of TINGO's own pages do not apply to them.
func Is(c echo.Context) bool { return strings.HasPrefix(c.Request().URL.Path, "/v1/") }

// Current is the website a /v1 request comes from.
func Current(c echo.Context) (db.ApiClient, bool) {
	cl, ok := c.Get(ctxClient).(db.ApiClient)
	return cl, ok
}

// AllowOrder returns what checkout asks right before it takes stock, so that
// only real orders count and not every failed try. nil on TINGO: no limit.
func AllowOrder(c echo.Context) func() bool {
	allow, _ := c.Get(ctxAllowOrder).(func() bool)
	return allow
}

// Authenticate admits requests with the key of a website that is on. A
// browser says where its page is from (Origin): that must be one of the
// website's addresses. Servers send none.
func Authenticate(q *db.Queries) echo.MiddlewareFunc {
	// shortcut: counted in memory per running instance, share the count when several instances are busy.
	limit := middleware.NewRateLimiterMemoryStoreWithConfig(middleware.RateLimiterMemoryStoreConfig{
		Rate: requestsPerSecond, Burst: requestBurst, ExpiresIn: 10 * time.Minute,
	})
	orders := middleware.NewRateLimiterMemoryStoreWithConfig(middleware.RateLimiterMemoryStoreConfig{
		Rate: rate.Every(time.Minute / ordersPerMinute), Burst: ordersPerMinute, ExpiresIn: 10 * time.Minute,
	})
	invalid := httpx.New(http.StatusUnauthorized, "invalid_api_key", "Send your website's key in the "+KeyHeader+" header.")
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			key := c.Request().Header.Get(KeyHeader)
			if !keyRe.MatchString(key) {
				return invalid
			}
			cl, err := q.GetApiClientByKey(c.Request().Context(), key)
			if errors.Is(err, pgx.ErrNoRows) {
				return invalid
			}
			if err != nil {
				return fmt.Errorf("get api client: %w", err)
			}
			if !cl.Active {
				return httpx.New(http.StatusForbidden, "api_key_off", "This website's key is turned off. Contact TINGO.")
			}
			if o := c.Request().Header.Get(echo.HeaderOrigin); o != "" && !slices.Contains(cl.Origins, o) {
				return httpx.New(http.StatusForbidden, "origin_not_allowed", o+" is not on this key's list of addresses. Contact TINGO to add it.")
			}
			visitor := cl.ID.String() + " " + c.RealIP()
			if ok, err := limit.Allow(visitor); err != nil || !ok {
				return httpx.New(http.StatusTooManyRequests, "rate_limited", "Too many requests. Please wait a moment.")
			}
			c.Set(ctxClient, cl)
			c.Set(ctxAllowOrder, func() bool {
				ok, err := orders.Allow(visitor)
				return err == nil && ok
			})
			return next(c)
		}
	}
}

// Serializer writes /v1 answers with full image addresses, since their
// readers are not on the host that serves the images.
type Serializer struct {
	echo.DefaultJSONSerializer
	Base string // https://tingo.yangla.store
}

// Quotes inside JSON text are escaped, so this matches real fields only.
var imagePath = regexp.MustCompile(`"([a-z_]*url)":"/`)

func (s Serializer) Serialize(c echo.Context, v any, indent string) error {
	if !Is(c) {
		return s.DefaultJSONSerializer.Serialize(c, v, indent)
	}
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	_, err = c.Response().Write(imagePath.ReplaceAll(b, []byte(`"${1}":"`+s.Base+`/`)))
	return err
}
