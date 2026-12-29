package cart

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"sync"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/address"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/shipping"
	"github.com/google/uuid"
)

// Rates tells Load where UPS quotes come from.
type Rates struct {
	Carriers *shipping.Carriers // nil, or no credentials saved: UPS is not offered
	Live     bool               // may call UPS; false inside transactions (cache only)
}

const (
	quoteTTL      = 15 * time.Minute
	quoteErrorTTL = time.Minute // don't hammer UPS while it fails
	upsTimeout    = 5 * time.Second
)

// cachedQuote is carts.shipping_rates.
type cachedQuote struct {
	Fingerprint string              `json:"fingerprint"`
	ExpiresAt   time.Time           `json:"expires_at"`
	Cents       map[uuid.UUID]int64 `json:"cents"`
	Failed      bool                `json:"failed"`
}

// quote returns the UPS quote for the cart: nil when UPS is off, a cached
// one when the fingerprint (destination, origins, packages) still matches,
// otherwise a live one (when r.Live) that is cached on the cart.
// stale reports a quote was needed but only the cache could be used.
func quote(ctx context.Context, q *db.Queries, c db.Cart, lines []db.ListCartLinesRow, cust Customer,
	std shipping.Package, r Rates, now time.Time) (qt *Quote, stale bool, err error) {
	ups, err := r.Carriers.UPS(ctx, q)
	if err != nil || ups == nil {
		return nil, false, err
	}
	reason, pkgs, _ := upsPlan(lines, cust, std)
	if reason != "" {
		return &Quote{}, false, nil
	}
	ids := make([]uuid.UUID, 0, len(pkgs))
	for _, p := range pkgs {
		ids = append(ids, p.ShipFrom)
	}
	rows, err := q.ListAddressesByIDs(ctx, ids)
	if err != nil {
		return nil, false, fmt.Errorf("ship-from addresses: %w", err)
	}
	from := make(map[uuid.UUID]address.Address, len(rows))
	for _, a := range rows {
		from[a.ID] = address.FromRow(a)
	}
	fp := fingerprint(*cust.Address, pkgs, from)

	var cached cachedQuote
	if len(c.ShippingRates) > 0 && json.Unmarshal(c.ShippingRates, &cached) == nil &&
		cached.Fingerprint == fp && now.Before(cached.ExpiresAt) {
		return &Quote{Cents: cached.Cents, Failed: cached.Failed}, false, nil
	}
	if !r.Live {
		return &Quote{Failed: true}, true, nil
	}

	fresh := fetchQuote(ctx, ups, *cust.Address, pkgs, from)
	ttl := quoteTTL
	if fresh.Failed {
		ttl = quoteErrorTTL
	}
	raw, err := json.Marshal(cachedQuote{Fingerprint: fp, ExpiresAt: now.Add(ttl), Cents: fresh.Cents, Failed: fresh.Failed})
	if err != nil {
		return nil, false, fmt.Errorf("encode quote: %w", err)
	}
	if err := q.SetCartShippingRates(ctx, db.SetCartShippingRatesParams{ID: c.ID, ShippingRates: raw}); err != nil {
		return nil, false, fmt.Errorf("cache quote: %w", err)
	}
	return fresh, false, nil
}

// fetchQuote asks UPS for every vendor box in parallel. Any failure fails the quote.
func fetchQuote(ctx context.Context, ups shipping.Rater, to address.Address, pkgs []vendorPackage, from map[uuid.UUID]address.Address) *Quote {
	ctx, cancel := context.WithTimeout(ctx, upsTimeout)
	defer cancel()
	out := &Quote{Cents: map[uuid.UUID]int64{}}
	var mu sync.Mutex
	var wg sync.WaitGroup
	for _, p := range pkgs {
		if !p.OK {
			out.Cents[p.VendorID] = 0 // everything free: no box
			continue
		}
		origin, ok := from[p.ShipFrom]
		if !ok {
			out.Failed = true
			continue
		}
		wg.Add(1)
		go func() {
			defer wg.Done()
			cents, err := ups.Rate(ctx, origin, to, p.VendorName, p.Pkg)
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				out.Failed = true
				return
			}
			out.Cents[p.VendorID] = cents
		}()
	}
	wg.Wait()
	if out.Failed {
		out.Cents = nil
	}
	return out
}

func fingerprint(to address.Address, pkgs []vendorPackage, from map[uuid.UUID]address.Address) string {
	type leg struct {
		Vendor uuid.UUID
		From   address.Address
		Pkg    shipping.Package
		OK     bool
	}
	legs := make([]leg, 0, len(pkgs))
	for _, p := range pkgs {
		legs = append(legs, leg{p.VendorID, from[p.ShipFrom], p.Pkg, p.OK})
	}
	b, _ := json.Marshal(struct {
		To   address.Address
		Legs []leg
	}{to, legs})
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}
