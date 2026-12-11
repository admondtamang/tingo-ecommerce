// Command tingo runs the TINGO backend.
//
//	tingo migrate   apply database migrations
//	tingo seed      reset the database to demo data (development only)
//	tingo api       serve the HTTP API
//	tingo worker    deliver outbox events (emails) and delete idle guest carts
//	tingo dev       migrate + api + worker in one process, dev sign-in on
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
	"github.com/admondtamang/simple-ecommerce/backend/internal/config"
	"github.com/admondtamang/simple-ecommerce/backend/internal/database"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/notify"
	"github.com/admondtamang/simple-ecommerce/backend/internal/server"
	"golang.org/x/sync/errgroup"
)

func main() {
	log := slog.New(slog.NewTextHandler(os.Stdout, nil))
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "usage: tingo <migrate|seed|api|worker|dev>")
		os.Exit(2)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1], log); err != nil {
		log.Error("exit", "cmd", os.Args[1], "err", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, cmd string, log *slog.Logger) error {
	cfg := config.Load()
	if cmd == "dev" {
		cfg.DevLogin = true // local development: password-less admin sign-in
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
	d := app.Deps{Cfg: cfg, Pool: pool, Q: db.New(pool), Log: log}

	switch cmd {
	case "seed":
		if err := database.Seed(ctx, pool); err != nil {
			return fmt.Errorf("seed: %w", err)
		}
		log.Info("demo data loaded")
		return nil
	case "api":
		if err := cfg.CheckSessionSecret(); err != nil {
			return err
		}
		if cfg.DevLogin {
			log.Warn("DEV_LOGIN=true: anyone can sign in to the admin without a password. Never use this in production.")
		}
		return serve(ctx, d)
	case "worker":
		g, gctx := errgroup.WithContext(ctx)
		g.Go(func() error { return notify.Run(gctx, d) })
		g.Go(func() error { return cart.RunJanitor(gctx, d) })
		return g.Wait()
	case "dev":
		g, gctx := errgroup.WithContext(ctx)
		g.Go(func() error { return serve(gctx, d) })
		g.Go(func() error { return notify.Run(gctx, d) })
		g.Go(func() error { return cart.RunJanitor(gctx, d) })
		return g.Wait()
	}
	return fmt.Errorf("unknown command %q", cmd)
}

func serve(ctx context.Context, d app.Deps) error {
	e := server.New(d)
	srv := &http.Server{Addr: d.Cfg.HTTPAddr, Handler: e, ReadHeaderTimeout: 5 * time.Second}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = srv.Shutdown(shutdown)
	}()
	d.Log.Info("api listening", "addr", d.Cfg.HTTPAddr)
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}
