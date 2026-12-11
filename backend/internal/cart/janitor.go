package cart

import (
	"context"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
)

const (
	// GuestCartTTL is how long an untouched guest cart is kept.
	GuestCartTTL = 30 * 24 * time.Hour
)

// DeleteIdleGuestCarts removes guest carts untouched for GuestCartTTL and
// returns how many went. Signed-in users' carts are kept.
func DeleteIdleGuestCarts(ctx context.Context, q *db.Queries, now time.Time) (int64, error) {
	return q.DeleteIdleGuestCarts(ctx, now.Add(-GuestCartTTL))
}
