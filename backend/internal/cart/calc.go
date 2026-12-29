// Package cart owns the server-side cart: the single source of truth for
// what a shopper is buying and what it costs.
//
// Calculate is the ONLY place cart totals are computed. Every cart endpoint
// and checkout call it on freshly loaded rows; nothing is cached.
package cart

import (
	"fmt"
	"slices"
	"sort"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/address"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/shipping"
	"github.com/google/uuid"
)

// Currencies a vendor can sell in (vendors.currency). Both have 100 minor units.
const (
	USD = "USD"
	NPR = "NPR"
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
	Currency    string    `json:"currency"`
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

// Billing is who pays and where. Its address fields sit at the top level
// next to name, the shape orders.billing_address has always had.
type Billing struct {
	Name string `json:"name"`
	address.Address
}

type Customer struct {
	Email   string           `json:"email,omitempty"`
	Phone   string           `json:"phone,omitempty"`
	Name    string           `json:"name,omitempty"`
	Address *address.Address `json:"address,omitempty"`
	// Billing is nil when billing is the same as shipping.
	Billing     *Billing `json:"billing"`
	SaveAddress bool     `json:"save_address"`
	Note        string   `json:"note,omitempty"`
}

type VendorGroup struct {
	Vendor    VendorRef `json:"vendor"`
	Subtotal  int64     `json:"subtotal"`
	ItemCount int       `json:"item_count"`
	// Discount is this vendor's share of the coupon discount (not serialised;
	// used by checkout to split the order).
	Discount      int64 `json:"-"`
	CommissionBps int32 `json:"-"`
	// Shipping is this vendor's share of shipping for the chosen method.
	Shipping int64 `json:"shipping"`
}

// Error codes match CartErrorCode in web/lib/types.ts.
const (
	ErrInsufficientStock = "insufficient_stock"
	ErrUnavailable       = "unavailable"
	ErrCODUnavailable    = "cod_unavailable"
	ErrCurrencyMismatch  = "currency_mismatch"
	ErrCouponInvalid     = "coupon_invalid"
	ErrCouponExpired     = "coupon_expired"
	ErrCouponMinSubtotal = "coupon_min_subtotal"
	ErrCouponExhausted   = "coupon_exhausted"
	// ErrShippingChanged (info): the chosen method is no longer available, another was used.
	ErrShippingChanged = "shipping_method_changed"
	// ErrShippingUnavailable (409): the delivery option asked for is not available.
	ErrShippingUnavailable = "shipping_unavailable"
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
	Shipping  Shipping       `json:"shipping"`
	Vendors   []VendorGroup  `json:"vendors"`
	Errors    []Problem      `json:"errors"`

	// needsRates: UPS could quote this cart but no fresh quote was at hand
	// (Load without Live); load again outside the transaction.
	needsRates bool
}

// Blocking reports whether checkout must be refused. Coupon problems are not
// blocking: the coupon is simply not applied. cod_unavailable only appears
// when no delivery option is left.
func (c Cart) Blocking() bool {
	for _, e := range c.Errors {
		switch e.Code {
		case ErrInsufficientStock, ErrUnavailable, ErrCODUnavailable, ErrCurrencyMismatch:
			return true
		}
	}
	return false
}

// NeedsArea reports that the delivery fee depends on the area and the shopper
// has not picked one: no fee is in the totals yet, and checkout must refuse.
func (c Cart) NeedsArea() bool {
	return c.Shipping.Area == nil && slices.ContainsFunc(c.Shipping.Options, func(o ShippingOption) bool {
		return o.Available && o.Area != ""
	})
}

// ── Calculator ─────────────────────────────────────────────────────

// Input is everything the calculator needs; all of it is read fresh.
type Input struct {
	Version  int32
	Lines    []db.ListCartLinesRow
	Coupon   *db.Coupon // nil when no coupon is attached
	Customer Customer
	Now      time.Time
	Method   string           // carts.shipping_method; "" = not chosen
	Area     string           // carts.delivery_area; "" = not picked
	Std      shipping.Package // the standard package (shipping_settings)
	UPS      *Quote           // nil = UPS not configured, option omitted
}

// Calculate builds the full cart view. Pure function: no I/O.
func Calculate(in Input) Cart {
	c := Cart{
		Version:  in.Version,
		Items:    make([]Item, 0, len(in.Lines)),
		Customer: in.Customer,
		Vendors:  []VendorGroup{},
		Errors:   []Problem{},
		Totals:   Totals{Currency: USD},
	}
	if len(in.Lines) > 0 {
		c.Totals.Currency = in.Lines[0].PriceCurrency
	}

	groups := map[uuid.UUID]*VendorGroup{}
	var order []uuid.UUID
	for _, l := range in.Lines {
		itemID := l.ItemID
		qty := int(l.Quantity)
		line := l.PriceCents * int64(qty)

		switch {
		case l.ProductStatus != "active" || !l.VendorActive || l.Stock == 0 || l.PriceCurrency != l.Currency:
			c.Errors = append(c.Errors, Problem{ErrUnavailable,
				fmt.Sprintf("%s (%s) is no longer available.", l.Title, l.Size), &itemID})
		case l.Currency != c.Totals.Currency:
			c.Errors = append(c.Errors, Problem{ErrCurrencyMismatch,
				fmt.Sprintf("%s (%s) is sold in %s, but your cart is in %s.", l.Title, l.Size, l.Currency, c.Totals.Currency), &itemID})
		case int32(qty) > l.Stock:
			c.Errors = append(c.Errors, Problem{ErrInsufficientStock,
				StockMessage(l.Stock, l.Title, l.Size), &itemID})
		}

		c.Items = append(c.Items, Item{
			ID: l.ItemID, VariantID: l.VariantID, ProductID: l.ProductID,
			Slug: l.Slug, Title: l.Title, ImageURL: l.ImageUrl, Color: l.Color, Size: l.Size, SKU: l.Sku,
			Vendor:   VendorRef{ID: l.VendorID, Name: l.VendorName},
			Currency: l.PriceCurrency, UnitPrice: l.PriceCents, Quantity: qty, LineTotal: line, MaxQuantity: int(l.Stock),
		})
		c.ItemCount += qty
		if !counts(l, c.Totals.Currency) {
			continue // shown and flagged, but in no total
		}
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
		if discount, problem := couponDiscount(*in.Coupon, c.Totals.Subtotal, c.Totals.Currency, in.Now); problem != nil {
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

	in.Lines = inCartCurrency(in.Lines)
	c.applyShipping(in)
	c.Totals.Total = c.Totals.Subtotal - c.Totals.Discount + c.Totals.Shipping
	return c
}

// counts tells whether a line is part of the totals and shipping: both its
// price and its vendor's fees are in the cart's currency. They differ from each
// other after the vendor switched, until the product is repriced.
func counts(l db.ListCartLinesRow, currency string) bool {
	return l.PriceCurrency == currency && l.Currency == currency
}

// inCartCurrency returns the lines that count, given that the first line's
// price sets the cart's currency.
func inCartCurrency(lines []db.ListCartLinesRow) []db.ListCartLinesRow {
	out := make([]db.ListCartLinesRow, 0, len(lines))
	for _, l := range lines {
		if counts(l, lines[0].PriceCurrency) {
			out = append(out, l)
		}
	}
	return out
}

// applyShipping picks the method and puts its cost on the vendors and totals.
// The chosen method wins when available; otherwise the first available one
// (COD, then UPS), with an info problem when the customer had chosen. An
// option for an area the shopper did not pick is never used: until they pick,
// no fee is charged. Areas and UPS never meet: a cart has one currency, only
// NPR vendors have areas and only USD vendors have UPS.
func (c *Cart) applyShipping(in Input) {
	opts := shippingOptions(in)
	c.Shipping = Shipping{Options: opts}
	want := in.Method
	if want == "" {
		want = MethodCOD
	}
	for i := range opts {
		if opts[i].Area != "" && opts[i].Area == in.Area {
			c.Shipping.Area = &opts[i].Area
		}
	}
	usable := func(o ShippingOption) bool { return o.Available && (o.Area == "" || o.Area == in.Area) }
	var pick *ShippingOption
	for i := range opts {
		if opts[i].Method == want && usable(opts[i]) {
			pick = &opts[i]
		}
	}
	if pick == nil {
		for i := range opts {
			if usable(opts[i]) {
				pick = &opts[i]
				break
			}
		}
		if pick != nil && in.Method != "" && len(in.Lines) > 0 {
			c.Errors = append(c.Errors, Problem{Code: ErrShippingChanged,
				Message: fmt.Sprintf("%s is not available for this cart right now, so %s is used.", MethodName(want, nil), MethodName(pick.Method, nil))})
		}
	}
	if pick == nil {
		c.Shipping.Method = want
		if c.NeedsArea() {
			c.Shipping.Method = MethodCOD
			return
		}
		// Address first: UPS may still become available at checkout.
		if slices.ContainsFunc(opts, func(o ShippingOption) bool { return o.Reason == ReasonAddressNeeded }) {
			return
		}
		for _, l := range in.Lines {
			if !l.CodEligible || !l.VendorCodEnabled {
				id := l.ItemID
				c.Errors = append(c.Errors, Problem{ErrCODUnavailable,
					fmt.Sprintf("%s can't be sent cash on delivery.", l.Title), &id})
			}
		}
		return
	}
	c.Shipping.Method = pick.Method
	cents := map[uuid.UUID]int64{}
	for _, v := range pick.Vendors {
		cents[v.VendorID] = v.Cents
	}
	for i := range c.Vendors {
		c.Vendors[i].Shipping = cents[c.Vendors[i].Vendor.ID]
		c.Totals.Shipping += c.Vendors[i].Shipping
	}
}

// MethodName is how a shipping method is named to people (cart messages, emails).
func MethodName(m string, area *string) string {
	switch {
	case m == MethodUPS:
		return UPSService
	case area == nil:
		return "Cash on delivery"
	case *area == AreaOutsideValley:
		return "Cash on delivery, outside Kathmandu Valley"
	}
	return "Cash on delivery, inside Kathmandu Valley"
}

// CheckCoupon validates a coupon against a subtotal without a full cart.
func CheckCoupon(cp db.Coupon, subtotal int64, currency string, now time.Time) *Problem {
	_, p := couponDiscount(cp, subtotal, currency, now)
	return p
}

func couponDiscount(cp db.Coupon, subtotal int64, currency string, now time.Time) (int64, *Problem) {
	switch {
	case !cp.Active:
		return 0, &Problem{Code: ErrCouponInvalid, Message: fmt.Sprintf("Coupon %s is not valid.", cp.Code)}
	case cp.ExpiresAt != nil && !now.Before(*cp.ExpiresAt):
		return 0, &Problem{Code: ErrCouponExpired, Message: fmt.Sprintf("Coupon %s has expired.", cp.Code)}
	case cp.MaxUses != nil && cp.UsedCount >= *cp.MaxUses:
		return 0, &Problem{Code: ErrCouponExhausted, Message: fmt.Sprintf("Coupon %s has been fully redeemed.", cp.Code)}
	case currency != USD && (cp.Kind != "percent" || cp.MinSubtotalCents > 0): // coupon amounts are in USD
		return 0, &Problem{Code: ErrCouponInvalid, Message: fmt.Sprintf("%s only works on orders in USD.", cp.Code)}
	case subtotal < cp.MinSubtotalCents:
		return 0, &Problem{Code: ErrCouponMinSubtotal,
			Message: fmt.Sprintf("%s needs a subtotal of %s.", cp.Code, Money(cp.MinSubtotalCents, USD))}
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
		s = Money(cp.Value, USD) + " off"
	}
	if cp.MinSubtotalCents > 0 {
		s += " orders over " + Money(cp.MinSubtotalCents, USD)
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

// Money formats minor units as $1,234.56, or as Rs 1,234 (Rs 1,234.50 when there are paisa).
func Money(cents int64, currency string) string {
	neg := cents < 0
	if neg {
		cents = -cents
	}
	whole := fmt.Sprintf("%d", cents/100)
	for i := len(whole) - 3; i > 0; i -= 3 {
		whole = whole[:i] + "," + whole[i:]
	}
	s := fmt.Sprintf("$%s.%02d", whole, cents%100)
	if currency == NPR {
		s = "Rs " + whole
		if cents%100 != 0 {
			s += fmt.Sprintf(".%02d", cents%100)
		}
	}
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
