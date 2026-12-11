package cart

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/jackc/pgx/v5"
)

// TokenHeader carries the guest cart token on requests and responses.
const TokenHeader = "Cart-Token"

// NewToken returns a random opaque guest token and the hash stored in the DB.
// Only the hash is persisted, so a database leak does not expose live carts.
func NewToken() (raw string, hash []byte, err error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", nil, fmt.Errorf("cart token: %w", err)
	}
	raw = base64.RawURLEncoding.EncodeToString(b)
	return raw, HashToken(raw), nil
}

func HashToken(raw string) []byte {
	sum := sha256.Sum256([]byte(raw))
	return sum[:]
}

// FindByToken returns the guest cart for a raw token, or pgx.ErrNoRows.
func FindByToken(ctx context.Context, q *db.Queries, raw string) (db.Cart, error) {
	if raw == "" {
		return db.Cart{}, pgx.ErrNoRows
	}
	return q.GetCartByTokenHash(ctx, HashToken(raw))
}

// Load reads a cart's current lines and coupon and runs the calculator.
// q may be bound to a transaction (checkout) or the pool (reads).
// The raw rows are returned too, for checkout to snapshot.
func Load(ctx context.Context, q *db.Queries, c db.Cart, now time.Time) (Cart, []db.ListCartLinesRow, error) {
	lines, err := q.ListCartLines(ctx, c.ID)
	if err != nil {
		return Cart{}, nil, fmt.Errorf("list cart lines: %w", err)
	}
	var coupon *db.Coupon
	if c.CouponID.Valid {
		cp, err := q.GetCouponByID(ctx, c.CouponID.UUID)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return Cart{}, nil, fmt.Errorf("get coupon: %w", err)
		}
		if err == nil {
			coupon = &cp
		}
	}
	var customer Customer
	if len(c.Customer) > 0 {
		if err := json.Unmarshal(c.Customer, &customer); err != nil {
			return Cart{}, nil, fmt.Errorf("decode cart customer: %w", err)
		}
	}
	view := Calculate(Input{Version: c.Version, Lines: lines, Coupon: coupon, Customer: customer, Now: now})
	return view, lines, nil
}

// EmptyView is the cart returned to a shopper who has no cart yet.
func EmptyView() Cart {
	return Calculate(Input{Version: 0, Now: time.Now()})
}
