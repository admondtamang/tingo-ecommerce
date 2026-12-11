// Package cart owns the server-side cart: the single source of truth for
// what a shopper is buying and what it costs.
//
// Calculate is the ONLY place cart totals are computed. Every cart endpoint
// and checkout call it on freshly loaded rows; nothing is cached.
package cart

import (
	"fmt"
	"sort"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/google/uuid"
)

// ── Response shapes (must match web/lib/types.ts) ──────────────────

type VendorRef struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
}

type Item struct {
	ID          uuid.UUID `json:"id"`
	VariantID   uuid.UUID `json:"variant_id"`
	ProductID   uuid.UUID `json:"product_id"`
	Slug        string    `json:"slug"`
	Title       string    `json:"title"`
	ImageURL    string    `json:"image_url"`
	Color       string    `json:"color"`
	Size        string    `json:"size"`
	SKU         string    `json:"sku"`
	Vendor      VendorRef `json:"vendor"`
	UnitPrice   int64     `json:"unit_price"`
	Quantity    int       `json:"quantity"`
	LineTotal   int64     `json:"line_total"`
	MaxQuantity int       `json:"max_quantity"`
}

type Totals struct {
	Subtotal int64  `json:"subtotal"`
	Discount int64  `json:"discount"`
	Shipping int64  `json:"shipping"`
	Total    int64  `json:"total"`
	Currency string `json:"currency"`
}

type AppliedCoupon struct {
	Code        string `json:"code"`
	Description string `json:"description"`
	Discount    int64  `json:"discount"`
}

type Address struct {
	Line1      string `json:"line1"`
	City       string `json:"city"`
	PostalCode string `json:"postal_code"`
}

type Customer struct {
	Email   string   `json:"email,omitempty"`
	Phone   string   `json:"phone,omitempty"`
	Name    string   `json:"name,omitempty"`
	Address *Address `json:"address,omitempty"`
	Note    string   `json:"note,omitempty"`
}

type VendorGroup struct {
	Vendor    VendorRef `json:"vendor"`
	Subtotal  int64     `json:"subtotal"`
	ItemCount int       `json:"item_count"`
	// Discount is this vendor's share of the coupon discount (not serialised;
	// used by checkout to split the order).
	Discount      int64 `json:"-"`
	CommissionBps int32 `json:"-"`
}

// Error codes match CartErrorCode in web/lib/types.ts.
const (
	ErrInsufficientStock = "insufficient_stock"
	ErrUnavailable       = "unavailable"
	ErrCODUnavailable    = "cod_unavailable"
	ErrCouponInvalid     = "coupon_invalid"
	ErrCouponExpired     = "coupon_expired"
	ErrCouponMinSubtotal = "coupon_min_subtotal"
	ErrCouponExhausted   = "coupon_exhausted"
)

type Problem struct {
	Code    string     `json:"code"`
	Message string     `json:"message"`
	ItemID  *uuid.UUID `json:"item_id,omitempty"`
}

type Cart struct {
	Version   int32          `json:"version"`
	Items     []Item         `json:"items"`
	ItemCount int            `json:"item_count"`
	Coupon    *AppliedCoupon `json:"coupon"`
	Totals    Totals         `json:"totals"`
	Customer  Customer       `json:"customer"`
	Vendors   []VendorGroup  `json:"vendors"`
	Errors    []Problem      `json:"errors"`
}

// Blocking reports whether checkout must be refused. Coupon problems are not
// blocking: the coupon is simply not applied.
func (c Cart) Blocking() bool {
	for _, e := range c.Errors {
		switch e.Code {
		case ErrInsufficientStock, ErrUnavailable, ErrCODUnavailable:
			return true
		}
	}
	return false
}

// ── Calculator ─────────────────────────────────────────────────────

// Input is everything the calculator needs; all of it is read fresh.
type Input struct {
	Version  int32
	Lines    []db.ListCartLinesRow
	Coupon   *db.Coupon // nil when no coupon is attached
	Customer Customer
	Now      time.Time
}

// Calculate builds the full cart view. Pure function: no I/O.
func Calculate(in Input) Cart {
	c := Cart{
		Version:  in.Version,
		Items:    make([]Item, 0, len(in.Lines)),
		Customer: in.Customer,
		Vendors:  []VendorGroup{},
		Errors:   []Problem{},
		Totals:   Totals{Currency: "USD"},
	}

	groups := map[uuid.UUID]*VendorGroup{}
	var order []uuid.UUID
	for _, l := range in.Lines {
		itemID := l.ItemID
		qty := int(l.Quantity)
		line := l.PriceCents * int64(qty)

		switch {
		case l.ProductStatus != "active" || !l.VendorActive || l.Stock == 0:
			c.Errors = append(c.Errors, Problem{ErrUnavailable,
				fmt.Sprintf("%s (%s) is no longer available.", l.Title, l.Size), &itemID})
		case int32(qty) > l.Stock:
			c.Errors = append(c.Errors, Problem{ErrInsufficientStock,
				StockMessage(l.Stock, l.Title, l.Size), &itemID})
		}
		if !l.CodEligible || !l.VendorCodEnabled {
			c.Errors = append(c.Errors, Problem{ErrCODUnavailable,
				fmt.Sprintf("%s can't be paid with Cash on Delivery.", l.Title), &itemID})
		}

		c.Items = append(c.Items, Item{
			ID: l.ItemID, VariantID: l.VariantID, ProductID: l.ProductID,
			Slug: l.Slug, Title: l.Title, ImageURL: l.ImageUrl, Color: l.Color, Size: l.Size, SKU: l.Sku,
			Vendor:    VendorRef{ID: l.VendorID, Name: l.VendorName},
			UnitPrice: l.PriceCents, Quantity: qty, LineTotal: line, MaxQuantity: int(l.Stock),
		})
		c.ItemCount += qty
		c.Totals.Subtotal += line

		g, ok := groups[l.VendorID]
		if !ok {
			g = &VendorGroup{Vendor: VendorRef{ID: l.VendorID, Name: l.VendorName}, CommissionBps: l.CommissionBps}
			groups[l.VendorID] = g
			order = append(order, l.VendorID)
		}
		g.Subtotal += line
		g.ItemCount += qty
	}

	if in.Coupon != nil {
		if discount, problem := couponDiscount(*in.Coupon, c.Totals.Subtotal, in.Now); problem != nil {
			c.Errors = append(c.Errors, *problem)
		} else if c.Totals.Subtotal > 0 {
			c.Totals.Discount = discount
			c.Coupon = &AppliedCoupon{Code: in.Coupon.Code, Description: CouponDescription(*in.Coupon), Discount: discount}
		}
	}

	for _, id := range order {
		c.Vendors = append(c.Vendors, *groups[id])
	}
	allocateDiscount(c.Vendors, c.Totals.Discount)

	c.Totals.Shipping = 0 // free shipping for now
	c.Totals.Total = c.Totals.Subtotal - c.Totals.Discount + c.Totals.Shipping
	return c
}

// CheckCoupon validates a coupon against a subtotal without a full cart.
func CheckCoupon(cp db.Coupon, subtotal int64, now time.Time) *Problem {
	_, p := couponDiscount(cp, subtotal, now)
	return p
}

func couponDiscount(cp db.Coupon, subtotal int64, now time.Time) (int64, *Problem) {
	switch {
	case !cp.Active:
		return 0, &Problem{Code: ErrCouponInvalid, Message: fmt.Sprintf("Coupon %s is not valid.", cp.Code)}
	case cp.ExpiresAt != nil && !now.Before(*cp.ExpiresAt):
		return 0, &Problem{Code: ErrCouponExpired, Message: fmt.Sprintf("Coupon %s has expired.", cp.Code)}
	case cp.MaxUses != nil && cp.UsedCount >= *cp.MaxUses:
		return 0, &Problem{Code: ErrCouponExhausted, Message: fmt.Sprintf("Coupon %s has been fully redeemed.", cp.Code)}
	case subtotal < cp.MinSubtotalCents:
		return 0, &Problem{Code: ErrCouponMinSubtotal,
			Message: fmt.Sprintf("%s needs a subtotal of %s.", cp.Code, Money(cp.MinSubtotalCents))}
	}
	if cp.Kind == "percent" {
		return subtotal * cp.Value / 100, nil // floor: never over-discount
	}
	return min(cp.Value, subtotal), nil
}

// CouponDescription is the human summary shown in the cart.
func CouponDescription(cp db.Coupon) string {
	var s string
	if cp.Kind == "percent" {
		s = fmt.Sprintf("%d%% off your order", cp.Value)
	} else {
		s = Money(cp.Value) + " off"
	}
	if cp.MinSubtotalCents > 0 {
		s += " orders over " + Money(cp.MinSubtotalCents)
	}
	return s
}

// allocateDiscount splits the discount across vendors proportionally to their
// subtotal using the largest-remainder method, so the shares sum exactly.
func allocateDiscount(groups []VendorGroup, discount int64) {
	var subtotal int64
	for _, g := range groups {
		subtotal += g.Subtotal
	}
	if discount == 0 || subtotal == 0 {
		return
	}
	type rem struct {
		i int
		r int64
	}
	rems := make([]rem, len(groups))
	var given int64
	for i := range groups {
		share := discount * groups[i].Subtotal
		groups[i].Discount = share / subtotal
		given += groups[i].Discount
		rems[i] = rem{i, share % subtotal}
	}
	sort.SliceStable(rems, func(a, b int) bool { return rems[a].r > rems[b].r })
	for k := 0; given < discount; k++ {
		groups[rems[k%len(rems)].i].Discount++
		given++
	}
}

// Money formats cents as $1,234.56 (USD only).
func Money(cents int64) string {
	neg := cents < 0
	if neg {
		cents = -cents
	}
	whole := fmt.Sprintf("%d", cents/100)
	for i := len(whole) - 3; i > 0; i -= 3 {
		whole = whole[:i] + "," + whole[i:]
	}
	s := fmt.Sprintf("$%s.%02d", whole, cents%100)
	if neg {
		s = "-" + s
	}
	return s
}

// StockMessage is the one wording for "not enough stock", used by the
// calculator and by add/update item conflicts.
func StockMessage(stock int32, title, size string) string {
	return fmt.Sprintf("Only %d left of %s (%s).", stock, title, size)
}
