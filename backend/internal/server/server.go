// Package server wires HTTP middleware and every module's routes.
package server

import (
	"net/http"

	"github.com/admondtamang/simple-ecommerce/backend/internal/admin"
	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
	"github.com/admondtamang/simple-ecommerce/backend/internal/catalog"
	"github.com/admondtamang/simple-ecommerce/backend/internal/checkout"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
)

func New(d app.Deps) *echo.Echo {
	e := echo.New()
	e.HideBanner = true
	e.HidePort = true
	e.HTTPErrorHandler = httpx.ErrorHandler(d.Log)

	e.Use(middleware.Recover())
	e.Use(middleware.RequestID())
	e.Use(middleware.BodyLimit("1M"))
	e.Use(middleware.RequestLoggerWithConfig(middleware.RequestLoggerConfig{
		LogMethod: true, LogURI: true, LogStatus: true, LogLatency: true, LogError: true,
		LogValuesFunc: func(c echo.Context, v middleware.RequestLoggerValues) error {
			d.Log.Info("http", "method", v.Method, "uri", v.URI, "status", v.Status, "latency_ms", v.Latency.Milliseconds())
			return nil
		},
	}))
	e.Use(middleware.CORSWithConfig(middleware.CORSConfig{
		AllowOrigins:  d.Cfg.CORSOrigins,
		AllowHeaders:  []string{echo.HeaderContentType, cart.TokenHeader},
		ExposeHeaders: []string{cart.TokenHeader},
	}))

	e.GET("/healthz", func(c echo.Context) error {
		if err := d.Pool.Ping(c.Request().Context()); err != nil {
			return c.JSON(http.StatusServiceUnavailable, map[string]string{"status": "db_down"})
		}
		return c.JSON(http.StatusOK, map[string]string{"status": "ok"})
	})

	store := e.Group("/store")
	catalog.Register(store, d)
	cart.Register(store, d)
	checkout.Register(store, d)

	admin.Register(e.Group("/admin"), d)
	return e
}
