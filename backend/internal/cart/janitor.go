package cart

import (
	"context"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
)

const (
	// GuestCartTTL is how long an untouched guest cart is kept.
	GuestCartTTL   = 30 * 24 * time.Hour
	janitorEvery   = time.Hour
	janitorTimeout = time.Minute
)

// DeleteIdleGuestCarts removes guest carts untouched for GuestCartTTL and
// returns how many went. Signed-in users' carts are kept.
func DeleteIdleGuestCarts(ctx context.Context, q *db.Queries, now time.Time) (int64, error) {
	return q.DeleteIdleGuestCarts(ctx, now.Add(-GuestCartTTL))
}

// RunJanitor deletes idle guest carts at start-up and then hourly until ctx ends.
func RunJanitor(ctx context.Context, d app.Deps) error {
	sweep := func() {
		ctx, cancel := context.WithTimeout(ctx, janitorTimeout)
		defer cancel()
		n, err := DeleteIdleGuestCarts(ctx, d.Q, time.Now())
		switch {
		case err != nil && ctx.Err() == nil:
			d.Log.Error("cart janitor", "err", err)
		case n > 0:
			d.Log.Info("cart janitor: deleted idle guest carts", "count", n)
		}
	}
	sweep()
	t := time.NewTicker(janitorEvery)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil
		case <-t.C:
			sweep()
		}
	}
}
