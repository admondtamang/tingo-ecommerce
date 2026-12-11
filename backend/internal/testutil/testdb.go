// Package testutil gives integration tests a private, migrated, seeded database.
package testutil

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io"
	"log/slog"
	"os"
	"strings"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/config"
	"github.com/admondtamang/simple-ecommerce/backend/internal/database"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/jackc/pgx/v5"
)

// NewDeps creates a fresh database (tingo_test_<random>), migrates and seeds
// it, and drops it when the test ends. Each test gets full isolation, so tests
// and parallel agents never share state.
//
// Admin connection: TEST_DATABASE_URL (default postgres://postgres@localhost:5432/postgres).
func NewDeps(t testing.TB) app.Deps {
	t.Helper()
	ctx := context.Background()
	adminURL := os.Getenv("TEST_DATABASE_URL")
	if adminURL == "" {
		adminURL = "postgres://postgres@localhost:5432/postgres?sslmode=disable"
	}
	admin, err := pgx.Connect(ctx, adminURL)
	if err != nil {
		t.Skipf("postgres not available: %v", err)
	}
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	name := "tingo_test_" + hex.EncodeToString(b)
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+name); err != nil {
		t.Fatalf("create test db: %v", err)
	}
	t.Cleanup(func() {
		_, _ = admin.Exec(context.Background(), "DROP DATABASE IF EXISTS "+name+" WITH (FORCE)")
		_ = admin.Close(context.Background())
	})

	url := replaceDBName(adminURL, name)
	if err := database.Migrate(url); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	pool, err := database.Connect(ctx, url)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(pool.Close)
	if err := database.Seed(ctx, pool); err != nil {
		t.Fatalf("seed: %v", err)
	}
	cfg := config.Load()
	cfg.DatabaseURL = url
	return app.Deps{Cfg: cfg, Pool: pool, Q: db.New(pool), Log: slog.New(slog.NewTextHandler(io.Discard, nil))}
}

func replaceDBName(url, name string) string {
	q := ""
	if i := strings.Index(url, "?"); i >= 0 {
		url, q = url[:i], url[i:]
	}
	i := strings.LastIndex(url, "/")
	return fmt.Sprintf("%s/%s%s", url[:i], name, q)
}
