// Package janitor deletes data that has outlived its use: idle guest carts,
// expired sessions and old password links. Run by `tingo worker`.
package janitor

import (
	"context"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
)

const (
	every   = time.Hour
	timeout = time.Minute
)

type job struct {
	name string
	run  func(ctx context.Context, q *db.Queries, now time.Time) (int64, error)
}

var jobs = []job{
	{"idle guest carts", cart.DeleteIdleGuestCarts},
	{"expired sessions", func(ctx context.Context, q *db.Queries, _ time.Time) (int64, error) {
		return q.DeleteExpiredSessions(ctx)
	}},
	{"old password links", func(ctx context.Context, q *db.Queries, _ time.Time) (int64, error) {
		return q.DeleteStalePasswordTokens(ctx)
	}},
}

// Sweep runs every job once and returns how many rows each deleted.
func Sweep(ctx context.Context, d app.Deps, now time.Time) map[string]int64 {
	out := make(map[string]int64, len(jobs))
	for _, j := range jobs {
		ctx, cancel := context.WithTimeout(ctx, timeout)
		n, err := j.run(ctx, d.Q, now)
		cancel()
		switch {
		case err != nil && ctx.Err() == nil:
			d.Log.Error("janitor", "job", j.name, "err", err)
		case n > 0:
			d.Log.Info("janitor: deleted", "job", j.name, "count", n)
		}
		out[j.name] = n
	}
	return out
}

// Run sweeps at start-up and then hourly until ctx ends.
func Run(ctx context.Context, d app.Deps) error {
	Sweep(ctx, d, time.Now())
	t := time.NewTicker(every)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil
		case <-t.C:
			Sweep(ctx, d, time.Now())
		}
	}
}
