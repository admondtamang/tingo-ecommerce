// Command tingo runs the TINGO backend.
//
//	tingo migrate   apply database migrations
//	tingo seed      reset the database to demo data (development only)
//	tingo api       serve the HTTP API
//	tingo worker    deliver outbox events (emails); delete idle guest carts, expired sessions and links
//	tingo dev       migrate + api + worker in one process, dev sign-in on
//	tingo create-admin -email <e> [-name <n>]
//	                make an account a super admin; prints a one-time link to set its password
//	tingo healthcheck  exit 0 when the local API answers /healthz (container health checks)
//
// With APP_ENV=production the settings are validated at startup (see
// config.Validate), logs are JSON, and `seed` and `dev` refuse to run.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/auth"
	"github.com/admondtamang/simple-ecommerce/backend/internal/config"
	"github.com/admondtamang/simple-ecommerce/backend/internal/database"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/janitor"
	"github.com/admondtamang/simple-ecommerce/backend/internal/notify"
	"github.com/admondtamang/simple-ecommerce/backend/internal/server"
	"github.com/admondtamang/simple-ecommerce/backend/internal/storage"
	"golang.org/x/sync/errgroup"
)

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "usage: tingo <migrate|seed|api|worker|dev|create-admin|healthcheck>")
		os.Exit(2)
	}
	cfg := config.Load()
	if os.Args[1] == "healthcheck" {
		os.Exit(healthcheck(cfg))
	}
	var log *slog.Logger
	if cfg.Production() {
		log = slog.New(slog.NewJSONHandler(os.Stdout, nil))
	} else {
		log = slog.New(slog.NewTextHandler(os.Stdout, nil))
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, cfg, os.Args[1], os.Args[2:], log); err != nil {
		log.Error("exit", "cmd", os.Args[1], "err", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, cfg config.Config, cmd string, args []string, log *slog.Logger) error {
	if cfg.Production() && (cmd == "seed" || cmd == "dev") {
		return fmt.Errorf("%q is for development only and refuses to run with APP_ENV=production", cmd)
	}
	if cmd == "dev" {
		cfg.DevLogin = true // local development: password-less admin sign-in
	}
	if err := cfg.Validate(); err != nil {
		return fmt.Errorf("configuration:\n%w", err)
	}
	if cmd == "migrate" || cmd == "dev" {
		if err := database.Migrate(cfg.DatabaseURL); err != nil {
			return fmt.Errorf("migrate: %w", err)
		}
		log.Info("migrations applied")
		if cmd == "migrate" {
			return nil
		}
	}

	pool, err := database.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	store, err := storage.New(cfg)
	if err != nil {
		return fmt.Errorf("storage: %w", err)
	}
	if store != nil {
		if err := store.EnsureBucket(ctx, cfg.S3Region); err != nil {
			log.Warn("storage: could not ensure bucket", "err", err)
		}
	}
	d := app.Deps{Cfg: cfg, Pool: pool, Q: db.New(pool), Log: log, Storage: store}

	switch cmd {
	case "seed":
		if err := database.Seed(ctx, pool); err != nil {
			return fmt.Errorf("seed: %w", err)
		}
		log.Info("demo data loaded")
		return nil
	case "create-admin":
		return createAdmin(ctx, d, args)
	case "api":
		if cfg.DevLogin {
			log.Warn("DEV_LOGIN=true: anyone can sign in to the admin without a password. Never use this in production.")
		}
		return serve(ctx, d)
	case "worker":
		g, gctx := errgroup.WithContext(ctx)
		g.Go(func() error { return notify.Run(gctx, d) })
		g.Go(func() error { return janitor.Run(gctx, d) })
		return g.Wait()
	case "dev":
		g, gctx := errgroup.WithContext(ctx)
		g.Go(func() error { return serve(gctx, d) })
		g.Go(func() error { return notify.Run(gctx, d) })
		g.Go(func() error { return janitor.Run(gctx, d) })
		return g.Wait()
	}
	return fmt.Errorf("unknown command %q", cmd)
}

func serve(ctx context.Context, d app.Deps) error {
	e := server.New(d)
	srv := &http.Server{
		Addr:              d.Cfg.HTTPAddr,
		Handler:           e,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       2 * time.Minute,
	}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdown)
	}()
	d.Log.Info("api listening", "addr", d.Cfg.HTTPAddr, "env", d.Cfg.Env, "store_url", d.Cfg.StoreURL, "dev_login", d.Cfg.DevLogin)
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

func createAdmin(ctx context.Context, d app.Deps, args []string) error {
	fs := flag.NewFlagSet("create-admin", flag.ContinueOnError)
	email := fs.String("email", "", "email of the account to make a super admin (required)")
	name := fs.String("name", "", "name for a new account")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if *email == "" {
		fs.Usage()
		return errors.New("-email is required")
	}
	res, err := auth.BootstrapSuperAdmin(ctx, d.Pool, d.Q, *email, *name, time.Now())
	if err != nil {
		return err
	}
	// Printed, not logged: the link is a one-time secret for the operator.
	if res.Token == "" {
		fmt.Printf("%s is a super admin. The account keeps its password; sign in at %s/admin/login\n", res.Email, d.Cfg.StoreURL)
		return nil
	}
	fmt.Printf("%s is a super admin. Open this link within 7 days to set the password (works once):\n%s/reset-password?token=%s\n",
		res.Email, d.Cfg.StoreURL, url.QueryEscape(res.Token))
	return nil
}

// healthcheck asks the API in this container for /healthz. Distroless images
// have no curl, so the binary checks itself.
func healthcheck(cfg config.Config) int {
	_, port, err := net.SplitHostPort(cfg.HTTPAddr)
	if err != nil {
		fmt.Fprintln(os.Stderr, "healthcheck: bad HTTP_ADDR:", err)
		return 1
	}
	client := http.Client{Timeout: 3 * time.Second}
	resp, err := client.Get("http://127.0.0.1:" + port + "/healthz")
	if err != nil {
		fmt.Fprintln(os.Stderr, "healthcheck:", err)
		return 1
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		fmt.Fprintln(os.Stderr, "healthcheck: status", resp.StatusCode)
		return 1
	}
	return 0
}
