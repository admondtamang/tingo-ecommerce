// Package server wires HTTP middleware and every module's routes.
package server

import (
	"github.com/admondtamang/simple-ecommerce/backend/internal/address"
	"net/http"
	"net/url"
	"strings"

	"github.com/admondtamang/simple-ecommerce/backend/internal/admin"
	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/auth"
	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
	"github.com/admondtamang/simple-ecommerce/backend/internal/catalog"
	"github.com/admondtamang/simple-ecommerce/backend/internal/checkout"
	"github.com/admondtamang/simple-ecommerce/backend/internal/config"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/admondtamang/simple-ecommerce/backend/internal/shipping"
	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
)

func New(d app.Deps) *echo.Echo {
	e := echo.New()
	e.HideBanner = true
	e.HidePort = true
	e.HTTPErrorHandler = httpx.ErrorHandler(d.Log)
	// Client IP (rate limits) from X-Forwarded-For, trusted only when the
	// direct peer is loopback or a private address (the Next.js proxy).
	e.IPExtractor = echo.ExtractIPFromXFFHeader()

	e.Use(middleware.Recover())
	e.Use(middleware.RequestID())
	e.Use(middleware.BodyLimitWithConfig(middleware.BodyLimitConfig{
		Limit: "1M",
		// Image uploads set their own, higher limit on the route.
		Skipper: func(c echo.Context) bool { return c.Path() == "/admin/vendors/:vendor/products/:id/images" },
	}))
	e.Use(middleware.RequestLoggerWithConfig(middleware.RequestLoggerConfig{
		LogMethod: true, LogURI: true, LogStatus: true, LogLatency: true, LogError: true,
		LogValuesFunc: func(c echo.Context, v middleware.RequestLoggerValues) error {
			d.Log.Info("http", "method", v.Method, "uri", v.URI, "status", v.Status, "latency_ms", v.Latency.Milliseconds())
			return nil
		},
	}))
	e.Use(middleware.CORSWithConfig(middleware.CORSConfig{
		AllowOrigins:     d.Cfg.CORSOrigins,
		AllowHeaders:     []string{echo.HeaderContentType, cart.TokenHeader},
		AllowCredentials: true,
		ExposeHeaders:    []string{cart.TokenHeader},
	}))

	sess := auth.NewSessions(d.Q, d.Cfg.StoreURL)
	e.Use(sameOrigin(d.Cfg))
	e.Use(sess.Middleware)

	e.GET("/healthz", func(c echo.Context) error {
		if err := d.Pool.Ping(c.Request().Context()); err != nil {
			return c.JSON(http.StatusServiceUnavailable, map[string]string{"status": "db_down"})
		}
		return c.JSON(http.StatusOK, map[string]string{"status": "ok"})
	})

	auth.Register(e.Group("/auth"), d, sess, cart.AdoptGuestCart(d.Pool, d.Q))

	store := e.Group("/store")
	catalog.Register(store, d)
	cart.Register(store, d, upsRater(d))
	checkout.Register(store, d, upsRater(d))
	address.Register(store, d)

	admin.Register(e.Group("/admin"), d, sess)
	return e
}

// sameOrigin rejects state-changing requests that a browser sent from another
// site (CSRF). Sessions are SameSite=Lax cookies already; this also covers
// same-site subdomains, so one vendor site cannot act on TINGO or on another.
// Allowed: a page calling its own hostname, STORE_URL and CORS_ORIGIN.
// Requests without an Origin header (non-browser clients) are allowed: they
// cannot carry a victim's cookie.
func sameOrigin(cfg config.Config) echo.MiddlewareFunc {
	allowed := map[string]bool{}
	for _, o := range append([]string{cfg.StoreURL}, cfg.CORSOrigins...) {
		if u, err := url.Parse(o); err == nil && u.Host != "" {
			allowed[u.Scheme+"://"+u.Host] = true
		}
	}
	scheme, _, _ := strings.Cut(cfg.StoreURL, "://")
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			switch c.Request().Method {
			case http.MethodGet, http.MethodHead, http.MethodOptions:
				return next(c)
			}
			if o := c.Request().Header.Get(echo.HeaderOrigin); o != "" && o != scheme+"://"+c.Request().Host && !allowed[o] {
				return httpx.New(http.StatusForbidden, "bad_origin", "Request blocked: it came from another site.")
			}
			return next(c)
		}
	}
}

// upsRater is the UPS client, or a nil interface when UPS is not configured
// (a nil *UPS inside the interface would look configured).
func upsRater(d app.Deps) shipping.Rater {
	c := d.Cfg
	if u := shipping.NewUPS(c.UPSClientID, c.UPSClientSecret, c.UPSAccountNumber, c.UPSEnv, c.UPSBaseURL); u != nil {
		return u
	}
	return nil
}
