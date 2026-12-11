package cart

import (
	"testing"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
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
	}
	for _, o := range opts {
		o(&l)
	}
	return l
}

func vendor(id uuid.UUID) lineOpt { return func(l *db.ListCartLinesRow) { l.VendorID = id } }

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
			if p := CheckCoupon(*cp, 5000, testNow); p == nil || p.Code != tt.code {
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
		if got := Money(cents); got != want {
			t.Errorf("Money(%d) = %s, want %s", cents, got, want)
		}
	}
}
