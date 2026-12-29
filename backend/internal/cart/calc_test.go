package cart

import (
	"slices"
	"testing"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/address"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/shipping"
	"github.com/google/uuid"
)

var testNow = time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)

type lineOpt func(*db.ListCartLinesRow)

func line(price int64, qty, stock int32, opts ...lineOpt) db.ListCartLinesRow {
	l := db.ListCartLinesRow{
		ItemID: uuid.New(), VariantID: uuid.New(), ProductID: uuid.New(),
		Title: "Tee", Size: "M", Sku: "SKU", Slug: "tee",
		PriceCents: price, Quantity: qty, Stock: stock,
		ProductStatus: "active", CodEligible: true,
		VendorID: uuid.New(), VendorName: "Vendor", VendorActive: true, VendorCodEnabled: true,
		Currency: USD, PriceCurrency: USD,
	}
	for _, o := range opts {
		o(&l)
	}
	return l
}

func vendor(id uuid.UUID) lineOpt { return func(l *db.ListCartLinesRow) { l.VendorID = id } }

func npr(l *db.ListCartLinesRow) { l.Currency, l.PriceCurrency = NPR, NPR }

func coupon(kind string, value int64) *db.Coupon {
	return &db.Coupon{ID: uuid.New(), Code: "TEST", Kind: kind, Value: value, Active: true}
}

func ptr[T any](v T) *T { return &v }

func hasError(c Cart, code string) bool {
	for _, e := range c.Errors {
		if e.Code == code {
			return true
		}
	}
	return false
}

func TestCalculateEmptyCart(t *testing.T) {
	c := Calculate(Input{Now: testNow})
	want := Totals{Currency: "USD"}
	if c.Totals != want || c.ItemCount != 0 || c.Coupon != nil {
		t.Fatalf("empty cart: got totals %+v count %d coupon %v", c.Totals, c.ItemCount, c.Coupon)
	}
	if c.Items == nil || c.Vendors == nil || c.Errors == nil {
		t.Fatal("empty cart slices must be non-nil (serialise as [])")
	}
}

func TestCalculateTotals(t *testing.T) {
	c := Calculate(Input{Now: testNow, Lines: []db.ListCartLinesRow{line(1250, 2, 10), line(999, 1, 10)}})
	if c.Totals.Subtotal != 3499 || c.Totals.Total != 3499 || c.ItemCount != 3 {
		t.Fatalf("got %+v count %d", c.Totals, c.ItemCount)
	}
	if c.Items[0].LineTotal != 2500 || c.Items[0].MaxQuantity != 10 {
		t.Fatalf("item: %+v", c.Items[0])
	}
}

func TestPercentDiscountFloors(t *testing.T) {
	c := Calculate(Input{Now: testNow, Lines: []db.ListCartLinesRow{line(1999, 1, 5)}, Coupon: coupon("percent", 10)})
	if c.Totals.Discount != 199 || c.Totals.Total != 1800 {
		t.Fatalf("got %+v", c.Totals)
	}
	if c.Coupon == nil || c.Coupon.Discount != 199 || c.Coupon.Description != "10% off your order" {
		t.Fatalf("coupon: %+v", c.Coupon)
	}
}

func TestFixedDiscountCappedAtSubtotal(t *testing.T) {
	c := Calculate(Input{Now: testNow, Lines: []db.ListCartLinesRow{line(3000, 1, 5)}, Coupon: coupon("fixed", 5000)})
	if c.Totals.Discount != 3000 || c.Totals.Total != 0 {
		t.Fatalf("got %+v", c.Totals)
	}
}

func TestCouponProblems(t *testing.T) {
	tests := []struct {
		name   string
		mutate func(*db.Coupon)
		code   string
	}{
		{"min subtotal", func(cp *db.Coupon) { cp.MinSubtotalCents = 10000 }, ErrCouponMinSubtotal},
		{"expired", func(cp *db.Coupon) { cp.ExpiresAt = ptr(testNow.Add(-time.Hour)) }, ErrCouponExpired},
		{"expires exactly now", func(cp *db.Coupon) { cp.ExpiresAt = ptr(testNow) }, ErrCouponExpired},
		{"exhausted", func(cp *db.Coupon) { cp.MaxUses = ptr[int32](5); cp.UsedCount = 5 }, ErrCouponExhausted},
		{"inactive", func(cp *db.Coupon) { cp.Active = false }, ErrCouponInvalid},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cp := coupon("fixed", 2000)
			tt.mutate(cp)
			c := Calculate(Input{Now: testNow, Lines: []db.ListCartLinesRow{line(5000, 1, 5)}, Coupon: cp})
			if !hasError(c, tt.code) {
				t.Fatalf("want error %s, got %+v", tt.code, c.Errors)
			}
			if c.Totals.Discount != 0 || c.Coupon != nil || c.Totals.Total != 5000 {
				t.Fatalf("coupon must not apply: totals %+v coupon %+v", c.Totals, c.Coupon)
			}
			if c.Blocking() {
				t.Fatal("coupon problems must not block checkout")
			}
			if p := CheckCoupon(*cp, 5000, USD, testNow); p == nil || p.Code != tt.code {
				t.Fatalf("CheckCoupon: got %+v", p)
			}
		})
	}
}

func TestStockProblems(t *testing.T) {
	short := line(1000, 3, 2)
	out := line(1000, 1, 0)
	draft := line(1000, 1, 5, func(l *db.ListCartLinesRow) { l.ProductStatus = "draft" })
	closed := line(1000, 1, 5, func(l *db.ListCartLinesRow) { l.VendorActive = false })
	c := Calculate(Input{Now: testNow, Lines: []db.ListCartLinesRow{short, out, draft, closed}})

	want := map[uuid.UUID]string{
		short.ItemID: ErrInsufficientStock, out.ItemID: ErrUnavailable,
		draft.ItemID: ErrUnavailable, closed.ItemID: ErrUnavailable,
	}
	if len(c.Errors) != len(want) {
		t.Fatalf("got errors %+v", c.Errors)
	}
	for _, e := range c.Errors {
		if e.ItemID == nil || want[*e.ItemID] != e.Code {
			t.Fatalf("unexpected error %+v", e)
		}
	}
	if !c.Blocking() {
		t.Fatal("stock problems must block checkout")
	}
}

func TestBlocking(t *testing.T) {
	ok := Calculate(Input{Now: testNow, Lines: []db.ListCartLinesRow{line(1000, 1, 5)}})
	if ok.Blocking() || len(ok.Errors) != 0 {
		t.Fatalf("healthy cart blocks: %+v", ok.Errors)
	}
	noCOD := Calculate(Input{Now: testNow, Lines: []db.ListCartLinesRow{
		line(1000, 1, 5, func(l *db.ListCartLinesRow) { l.CodEligible = false }),
	}})
	if !hasError(noCOD, ErrCODUnavailable) || !noCOD.Blocking() {
		t.Fatalf("cod_unavailable must block: %+v", noCOD.Errors)
	}
}

func TestVendorDiscountAllocationSumsExactly(t *testing.T) {
	a, b, c := uuid.New(), uuid.New(), uuid.New()
	lines := []db.ListCartLinesRow{
		line(1000, 1, 5, vendor(a)),
		line(1000, 1, 5, vendor(b)),
		line(1000, 1, 5, vendor(c)),
		line(1, 1, 5, vendor(c)), // odd cent: subtotal 3001
	}
	for _, discount := range []int64{1, 100, 1001, 2999, 3001} {
		cart := Calculate(Input{Now: testNow, Lines: lines, Coupon: coupon("fixed", discount)})
		if len(cart.Vendors) != 3 {
			t.Fatalf("want 3 vendor groups, got %d", len(cart.Vendors))
		}
		var sum, subtotal int64
		for _, g := range cart.Vendors {
			if g.Discount < 0 || g.Discount > g.Subtotal {
				t.Fatalf("discount %d: bad share %+v", discount, g)
			}
			sum += g.Discount
			subtotal += g.Subtotal
		}
		if sum != cart.Totals.Discount || cart.Totals.Discount != discount || subtotal != 3001 {
			t.Fatalf("discount %d: shares sum %d, totals %+v", discount, sum, cart.Totals)
		}
	}
	// Equal vendors, 100 off: largest remainder gives 34/33/33.
	even := Calculate(Input{Now: testNow, Lines: lines[:3], Coupon: coupon("fixed", 100)})
	got := []int64{even.Vendors[0].Discount, even.Vendors[1].Discount, even.Vendors[2].Discount}
	if got[0]+got[1]+got[2] != 100 || max(got[0], got[1], got[2])-min(got[0], got[1], got[2]) != 1 {
		t.Fatalf("uneven split: %v", got)
	}
}

func TestMoney(t *testing.T) {
	for cents, want := range map[int64]string{0: "$0.00", 5: "$0.05", 10000: "$100.00", 123456789: "$1,234,567.89", -250: "-$2.50"} {
		if got := Money(cents, USD); got != want {
			t.Errorf("Money(%d) = %s, want %s", cents, got, want)
		}
	}
	for cents, want := range map[int64]string{0: "Rs 0", 5: "Rs 0.05", 120000: "Rs 1,200", 120050: "Rs 1,200.50", 123456700: "Rs 1,234,567", -25000: "-Rs 250"} {
		if got := Money(cents, NPR); got != want {
			t.Errorf("Money(%d) = %s, want %s", cents, got, want)
		}
	}
}

// ── Currency ───────────────────────────────────────────────────────

func TestCalculateNPRCart(t *testing.T) {
	c := Calculate(Input{Now: testNow, Lines: []db.ListCartLinesRow{line(120000, 2, 5, npr, shipOpts(15000, false))}, Coupon: coupon("percent", 10)})
	want := Totals{Subtotal: 240000, Discount: 24000, Shipping: 15000, Total: 231000, Currency: NPR}
	if c.Totals != want || c.Items[0].Currency != NPR || len(c.Errors) != 0 {
		t.Fatalf("totals %+v items %+v errors %+v", c.Totals, c.Items, c.Errors)
	}
}

// The first line decides the currency; the others are shown and flagged, but
// count in no total, vendor group, coupon base or shipping.
func TestCalculateMixedCart(t *testing.T) {
	a := uuid.New()
	first := line(1000, 1, 5, vendor(a), shipOpts(300, true))
	other := line(120000, 2, 5, npr, shipOpts(15000, false), func(l *db.ListCartLinesRow) { l.CodEligible = false })
	c := Calculate(Input{Now: testNow, Lines: []db.ListCartLinesRow{first, other, line(500, 1, 5, vendor(a), shipOpts(300, true))},
		Coupon: coupon("percent", 10), UPS: &Quote{Cents: map[uuid.UUID]int64{a: 900}}, Customer: Customer{Address: addr()}})

	want := Totals{Subtotal: 1500, Discount: 150, Shipping: 300, Total: 1650, Currency: USD}
	if c.Totals != want {
		t.Fatalf("totals %+v", c.Totals)
	}
	if len(c.Items) != 3 || c.ItemCount != 4 || c.Items[1].Currency != NPR || c.Items[1].LineTotal != 240000 {
		t.Fatalf("count %d items %+v", c.ItemCount, c.Items)
	}
	if len(c.Vendors) != 1 || c.Vendors[0].Subtotal != 1500 || len(c.Shipping.Options[0].Vendors) != 1 {
		t.Fatalf("vendors %+v shipping %+v", c.Vendors, c.Shipping)
	}
	if ups := option(c, MethodUPS); !ups.Available || ups.Total != 900 {
		t.Fatalf("the flagged item must not turn UPS off: %+v", ups)
	}
	if len(c.Errors) != 1 || c.Errors[0].Code != ErrCurrencyMismatch || *c.Errors[0].ItemID != other.ItemID || !c.Blocking() {
		t.Fatalf("errors %+v", c.Errors)
	}
}

// The vendor switched to NPR and has not repriced this $8 item: it never sells,
// still reads $8, and neither it nor the vendor's new rupee fee is in the totals.
func TestCalculateStalePriceCurrency(t *testing.T) {
	stale := line(800, 1, 5, npr, shipOpts(15000, false), func(l *db.ListCartLinesRow) { l.PriceCurrency = USD })
	shirt := line(1000, 1, 5)
	for name, lines := range map[string][]db.ListCartLinesRow{"alone": {stale}, "first": {stale, shirt}, "second": {shirt, stale}} {
		c := Calculate(Input{Now: testNow, Lines: lines})
		if len(c.Errors) != 1 || c.Errors[0].Code != ErrUnavailable || *c.Errors[0].ItemID != stale.ItemID || !c.Blocking() {
			t.Fatalf("%s: errors %+v", name, c.Errors)
		}
		sum := int64(1000 * (len(lines) - 1))
		if want := (Totals{Subtotal: sum, Total: sum, Currency: USD}); c.Totals != want {
			t.Fatalf("%s: totals %+v", name, c.Totals)
		}
		for _, it := range c.Items {
			if it.Currency != USD {
				t.Fatalf("%s: item %+v", name, it)
			}
		}
	}
}

func TestCouponsInNPR(t *testing.T) {
	withMin := func(cp *db.Coupon) *db.Coupon { cp.MinSubtotalCents = 1000; return cp }
	expired := func(cp *db.Coupon) *db.Coupon { cp.ExpiresAt = ptr(testNow); return cp }
	for _, tt := range []struct {
		name string
		cp   *db.Coupon
		code string
	}{
		{"percent", coupon("percent", 10), ""},
		{"percent with a minimum", withMin(coupon("percent", 10)), ErrCouponInvalid},
		{"fixed", coupon("fixed", 2000), ErrCouponInvalid},
		{"expired comes first", expired(coupon("fixed", 2000)), ErrCouponExpired},
	} {
		p := CheckCoupon(*tt.cp, 120000, NPR, testNow)
		if (p == nil) != (tt.code == "") || (p != nil && p.Code != tt.code) {
			t.Errorf("%s: %+v", tt.name, p)
		}
		if tt.code == ErrCouponInvalid && p != nil && p.Message != "TEST only works on orders in USD." {
			t.Errorf("%s: message %q", tt.name, p.Message)
		}
	}
}

// ── Shipping ───────────────────────────────────────────────────────

func addr() *address.Address {
	return &address.Address{Line1: "1 Main St", City: "Austin", State: "TX", PostalCode: "78701", CountryCode: "US"}
}

func shipOpts(fee int64, ups bool, opts ...lineOpt) lineOpt {
	return func(l *db.ListCartLinesRow) {
		l.CodFeeCents = fee
		if ups {
			l.VendorShippingCarrier = shipping.CarrierUPS
		}
		l.ShipFromAddressID = uuid.NullUUID{UUID: uuid.New(), Valid: ups}
		l.WeightG, l.LengthMm, l.WidthMm, l.HeightMm = ptr[int32](200), ptr[int32](300), ptr[int32](200), ptr[int32](30)
		for _, o := range opts {
			o(l)
		}
	}
}

func option(c Cart, method string) ShippingOption {
	for _, o := range c.Shipping.Options {
		if o.Method == method {
			return o
		}
	}
	return ShippingOption{}
}

func TestShippingCODSumsVendorFees(t *testing.T) {
	a, b := uuid.New(), uuid.New()
	c := Calculate(Input{Now: testNow, Lines: []db.ListCartLinesRow{
		line(1000, 1, 5, vendor(a), shipOpts(300, false)),
		line(500, 2, 5, vendor(a), shipOpts(300, false)), // same vendor: one fee
		line(2000, 1, 5, vendor(b), shipOpts(500, false)),
	}})
	if c.Shipping.Method != MethodCOD || len(c.Shipping.Options) != 1 { // UPS not configured: omitted
		t.Fatalf("shipping = %+v", c.Shipping)
	}
	if c.Totals.Shipping != 800 || c.Totals.Total != 4000+800 || c.Vendors[0].Shipping != 300 || c.Vendors[1].Shipping != 500 {
		t.Fatalf("totals %+v vendors %+v", c.Totals, c.Vendors)
	}
}

func TestShippingUPS(t *testing.T) {
	a, b := uuid.New(), uuid.New()
	noSize := func(l *db.ListCartLinesRow) { l.LengthMm = nil; l.Title = "Beanie" }
	lines := []db.ListCartLinesRow{
		line(1000, 1, 5, vendor(a), shipOpts(300, true, noSize)),
		line(2000, 1, 5, vendor(b), shipOpts(0, true)),
	}
	quote := &Quote{Cents: map[uuid.UUID]int64{a: 1290, b: 850}}

	// No address yet: UPS waits for it; COD stays the method.
	c := Calculate(Input{Now: testNow, Lines: lines, UPS: quote, Method: MethodUPS})
	if o := option(c, MethodUPS); o.Available || o.Reason != ReasonAddressNeeded || c.Shipping.Method != MethodCOD {
		t.Fatalf("no address: %+v", c.Shipping)
	}

	c = Calculate(Input{Now: testNow, Lines: lines, UPS: quote, Method: MethodUPS, Customer: Customer{Address: addr()}})
	ups := option(c, MethodUPS)
	if !ups.Available || ups.Total != 2140 || c.Shipping.Method != MethodUPS || c.Totals.Shipping != 2140 ||
		c.Totals.Total != 3000+2140 || c.Vendors[0].Shipping != 1290 {
		t.Fatalf("ups: %+v totals %+v", c.Shipping, c.Totals)
	}
	if len(ups.Warnings) != 1 || ups.Warnings[0].Code != WarnStandardPackage || ups.Warnings[0].Title != "Beanie" {
		t.Fatalf("warnings %+v", ups.Warnings)
	}
	if len(c.Errors) != 0 {
		t.Fatalf("errors %+v", c.Errors)
	}

	// UPS failed: falls back to COD and says so.
	c = Calculate(Input{Now: testNow, Lines: lines, UPS: &Quote{Failed: true}, Method: MethodUPS, Customer: Customer{Address: addr()}})
	if option(c, MethodUPS).Reason != ReasonUPSError || c.Shipping.Method != MethodCOD || !hasError(c, ErrShippingChanged) ||
		c.Blocking() || c.Totals.Shipping != 300 {
		t.Fatalf("fallback: %+v %+v", c.Shipping, c.Errors)
	}
}

func TestShippingUnavailable(t *testing.T) {
	a := uuid.New()
	codOnly := line(1000, 1, 5, vendor(a), shipOpts(0, false))
	c := Calculate(Input{Now: testNow, Lines: []db.ListCartLinesRow{codOnly, line(500, 1, 5, shipOpts(0, true))},
		UPS: &Quote{}, Customer: Customer{Address: addr()}})
	if option(c, MethodUPS).Reason != ReasonVendorCODOnly {
		t.Fatalf("cod-only vendor: %+v", c.Shipping)
	}

	// Not COD-eligible and UPS off: nothing left, the cart blocks on the item.
	noCOD := func(l *db.ListCartLinesRow) { l.CodEligible = false }
	c = Calculate(Input{Now: testNow, Lines: []db.ListCartLinesRow{line(1000, 1, 5, shipOpts(0, true, noCOD))}})
	if option(c, MethodCOD).Reason != ReasonCODUnavailable || !hasError(c, ErrCODUnavailable) || !c.Blocking() {
		t.Fatalf("no option: %+v %+v", c.Shipping, c.Errors)
	}

	// Same item with UPS quoting: UPS is used, nothing blocks.
	l := line(1000, 1, 5, shipOpts(0, true, noCOD))
	c = Calculate(Input{Now: testNow, Lines: []db.ListCartLinesRow{l}, UPS: &Quote{Cents: map[uuid.UUID]int64{l.VendorID: 700}},
		Customer: Customer{Address: addr()}})
	if c.Shipping.Method != MethodUPS || c.Blocking() || c.Totals.Shipping != 700 || hasError(c, ErrShippingChanged) {
		t.Fatalf("ups only: %+v %+v", c.Shipping, c.Errors)
	}

	// ...and before the address is known, it doesn't block either.
	c = Calculate(Input{Now: testNow, Lines: []db.ListCartLinesRow{l}, UPS: &Quote{}})
	if c.Blocking() {
		t.Fatalf("address needed should not block: %+v", c.Errors)
	}
}

func TestShippingFreeItemsAndCoupon(t *testing.T) {
	free := func(l *db.ListCartLinesRow) { l.FreeShipping = true }
	l := line(1000, 1, 5, shipOpts(250, true, free))
	_, pkgs, _ := upsPlan([]db.ListCartLinesRow{l}, Customer{Address: addr()}, shipping.Package{WeightG: 1, LengthMM: 1, WidthMM: 1, HeightMM: 1})
	if len(pkgs) != 1 || pkgs[0].OK {
		t.Fatalf("free items need no box: %+v", pkgs)
	}
	// Free shipping does not waive the COD fee; coupons never touch shipping.
	c := Calculate(Input{Now: testNow, Lines: []db.ListCartLinesRow{l}, Coupon: coupon("percent", 50)})
	if c.Totals.Shipping != 250 || c.Totals.Discount != 500 || c.Totals.Total != 750 {
		t.Fatalf("totals %+v", c.Totals)
	}
}

// outside gives a line's vendor a second fee, outside Kathmandu Valley.
func outside(fee int64) lineOpt {
	return func(l *db.ListCartLinesRow) { l.OutsideValleyFeeCents = &fee }
}

func TestShippingAreas(t *testing.T) {
	a, b := uuid.New(), uuid.New()
	// Vendor a charges by area; vendor b has one fee, charged in both.
	two := []db.ListCartLinesRow{
		line(120000, 1, 5, npr, vendor(a), shipOpts(10000, false, outside(20000))),
		line(50000, 1, 5, npr, vendor(b), shipOpts(5000, false)),
	}
	oneFee := []db.ListCartLinesRow{line(120000, 1, 5, npr, shipOpts(10000, false))}
	noCOD := []db.ListCartLinesRow{line(120000, 1, 5, npr, shipOpts(10000, false, outside(20000), func(l *db.ListCartLinesRow) { l.CodEligible = false }))}

	for _, tt := range []struct {
		name      string
		in        Input
		options   int
		area      string // "" = null
		shipping  int64
		needsArea bool
		errors    []string
	}{
		{"one fee", Input{Lines: oneFee}, 1, "", 10000, false, nil},
		{"inside", Input{Lines: two, Method: MethodCOD, Area: AreaInsideValley}, 2, AreaInsideValley, 15000, false, nil},
		{"outside", Input{Lines: two, Method: MethodCOD, Area: AreaOutsideValley}, 2, AreaOutsideValley, 25000, false, nil},
		{"area without a method", Input{Lines: two, Area: AreaOutsideValley}, 2, AreaOutsideValley, 25000, false, nil},
		{"not picked", Input{Lines: two, Method: MethodCOD}, 2, "", 0, true, nil},
		{"area left from before", Input{Lines: oneFee, Method: MethodCOD, Area: AreaOutsideValley}, 1, "", 10000, false, nil},
		{"stale ups, not picked", Input{Lines: two, Method: MethodUPS, UPS: &Quote{}}, 3, "", 0, true, nil},
		{"stale ups, picked", Input{Lines: two, Method: MethodUPS, UPS: &Quote{}, Area: AreaOutsideValley}, 3, AreaOutsideValley, 25000, false, []string{ErrShippingChanged}},
		{"no COD, not picked", Input{Lines: noCOD}, 2, "", 0, false, []string{ErrCODUnavailable}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			tt.in.Now = testNow
			c := Calculate(tt.in)
			area := ""
			if c.Shipping.Area != nil {
				area = *c.Shipping.Area
			}
			if c.Shipping.Method != MethodCOD || len(c.Shipping.Options) != tt.options || area != tt.area || c.NeedsArea() != tt.needsArea {
				t.Fatalf("shipping %+v area %q needs area %v", c.Shipping, area, c.NeedsArea())
			}
			var shares int64
			for _, g := range c.Vendors {
				shares += g.Shipping
			}
			if c.Totals.Shipping != tt.shipping || shares != tt.shipping || c.Totals.Total != c.Totals.Subtotal+tt.shipping {
				t.Fatalf("totals %+v vendors %+v", c.Totals, c.Vendors)
			}
			var codes []string
			for _, e := range c.Errors {
				codes = append(codes, e.Code)
			}
			if !slices.Equal(codes, tt.errors) || c.Blocking() != slices.Contains(tt.errors, ErrCODUnavailable) {
				t.Fatalf("errors %+v blocking %v", c.Errors, c.Blocking())
			}
		})
	}

	// Both prices are listed before anything is picked, inside first.
	opts := Calculate(Input{Now: testNow, Lines: two}).Shipping.Options
	if len(opts) != 2 {
		t.Fatalf("options %+v", opts)
	}
	in, out := opts[0], opts[1]
	if in.Area != AreaInsideValley || !in.Available || in.Total != 15000 || !slices.Equal(in.Vendors, []VendorShipping{{a, 10000}, {b, 5000}}) {
		t.Errorf("inside %+v", in)
	}
	if out.Area != AreaOutsideValley || !out.Available || out.Total != 25000 || !slices.Equal(out.Vendors, []VendorShipping{{a, 20000}, {b, 5000}}) {
		t.Errorf("outside %+v", out)
	}
}

func TestMethodName(t *testing.T) {
	for _, tt := range []struct {
		method string
		area   *string
		want   string
	}{
		{MethodCOD, nil, "Cash on delivery"},
		{MethodCOD, ptr(AreaInsideValley), "Cash on delivery, inside Kathmandu Valley"},
		{MethodCOD, ptr(AreaOutsideValley), "Cash on delivery, outside Kathmandu Valley"},
		{MethodUPS, nil, "UPS Ground"},
	} {
		if got := MethodName(tt.method, tt.area); got != tt.want {
			t.Errorf("MethodName(%s) = %q, want %q", tt.method, got, tt.want)
		}
	}
}
