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
	"github.com/admondtamang/simple-ecommerce/backend/internal/shipping"
	"github.com/google/uuid"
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

// FindByToken returns the guest cart for a raw token, or pgx.ErrNoRows. client
// is the website (/v1) it must have been made on; invalid: TINGO.
func FindByToken(ctx context.Context, q *db.Queries, raw string, client uuid.NullUUID) (db.Cart, error) {
	if raw == "" {
		return db.Cart{}, pgx.ErrNoRows
	}
	return q.GetCartByTokenHash(ctx, db.GetCartByTokenHashParams{TokenHash: HashToken(raw), ApiClientID: client})
}

// Load reads a cart's current lines, coupon and shipping inputs and runs the
// calculator. q may be bound to a transaction (checkout) or the pool (reads);
// inside a transaction pass r.Live=false so UPS is never called under a lock.
// The raw rows are returned too, for checkout to snapshot.
func Load(ctx context.Context, q *db.Queries, c db.Cart, now time.Time, r Rates) (Cart, []db.ListCartLinesRow, error) {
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
	st, err := q.GetShippingSettings(ctx)
	if err != nil {
		return Cart{}, nil, fmt.Errorf("shipping settings: %w", err)
	}
	std := shipping.Package{WeightG: int64(st.StandardWeightG), LengthMM: int64(st.StandardLengthMm),
		WidthMM: int64(st.StandardWidthMm), HeightMM: int64(st.StandardHeightMm)}
	ups, stale, err := quote(ctx, q, c, inCartCurrency(lines), customer, std, r, now)
	if err != nil {
		return Cart{}, nil, err
	}
	method := ""
	if c.ShippingMethod != nil {
		method = *c.ShippingMethod
	}
	area := ""
	if c.DeliveryArea != nil {
		area = *c.DeliveryArea
	}
	view := Calculate(Input{Version: c.Version, Lines: lines, Coupon: coupon, Customer: customer, Now: now,
		Method: method, Area: area, Std: std, UPS: ups})
	view.needsRates = stale
	return view, lines, nil
}

// NeedsRates reports that the view was built without a fresh UPS quote
// (Load without Live); load again outside the transaction to get one.
func (c Cart) NeedsRates() bool { return c.needsRates }

// EmptyView is the cart returned to a shopper who has no cart yet.
func EmptyView() Cart {
	return Calculate(Input{Version: 0, Now: time.Now()})
}
