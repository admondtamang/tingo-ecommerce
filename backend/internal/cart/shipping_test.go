package cart_test

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
	"github.com/admondtamang/simple-ecommerce/backend/internal/server"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
)

// TestCartUPSShipping: the cart quotes UPS once per fingerprint, re-quotes
// when the address changes, lets the customer pick UPS, and checkout charges it.
func TestCartUPSShipping(t *testing.T) {
	var rates atomic.Int32
	var upsDown atomic.Bool
	ups := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/security/v1/oauth/token":
			fmt.Fprint(w, `{"access_token":"tok","expires_in":"14399"}`)
		case "/api/rating/v2403/Rate":
			rates.Add(1)
			if upsDown.Load() {
				w.WriteHeader(http.StatusInternalServerError)
				return
			}
			fmt.Fprint(w, `{"RateResponse":{"RatedShipment":{"TotalCharges":{"CurrencyCode":"USD","MonetaryValue":"12.90"}}}}`)
		}
	}))
	defer ups.Close()

	d := testutil.NewDeps(t)
	d.Cfg.UPSClientID, d.Cfg.UPSClientSecret, d.Cfg.UPSAccountNumber, d.Cfg.UPSBaseURL = "cid", "secret", "ACCT", ups.URL
	ctx := context.Background()
	// KnitLab ships with UPS from Portland and charges $3 for COD.
	if _, err := d.Pool.Exec(ctx, `
		WITH a AS (INSERT INTO addresses (vendor_id, line1, city, state, state_code, postal_code, country_code)
		           SELECT id, '10 Mill St', 'Portland', 'Oregon', 'OR', '97201', 'US' FROM vendors WHERE slug = 'knitlab'
		           RETURNING id, vendor_id)
		UPDATE vendors v SET ups_enabled = true, cod_fee_cents = 300, ship_from_address_id = a.id FROM a WHERE v.id = a.vendor_id`); err != nil {
		t.Fatal(err)
	}
	c := &client{t: t, e: server.New(d)}
	c.cart(http.MethodPost, "/store/cart/items", addReq{c.variant("french-terry-crewneck", "S"), 1}) // KnitLab

	got := c.cart(http.MethodGet, "/store/cart", nil)
	if got.Shipping.Method != cart.MethodCOD || got.Totals.Shipping != 300 || len(got.Shipping.Options) != 2 ||
		got.Shipping.Options[1].Reason != cart.ReasonAddressNeeded {
		t.Fatalf("before address: %+v totals %+v", got.Shipping, got.Totals)
	}
	c.fail(http.MethodPut, "/store/cart/shipping", map[string]string{"method": "ups"}, http.StatusConflict, cart.ErrShippingUnavailable)
	c.fail(http.MethodPut, "/store/cart/shipping", map[string]string{"method": "pigeon"}, http.StatusUnprocessableEntity, "validation_failed")

	austin := map[string]any{"line1": "1 Main St", "city": "Austin", "state": "TX", "postal_code": "78701", "country_code": "US"}
	c.cart(http.MethodPatch, "/store/cart/customer", map[string]any{"email": "ada@example.com", "name": "Ada", "address": austin})
	got = c.cart(http.MethodPut, "/store/cart/shipping", map[string]string{"method": "ups"})
	if got.Shipping.Method != cart.MethodUPS || got.Totals.Shipping != 1290 || got.Vendors[0].Shipping != 1290 {
		t.Fatalf("ups: %+v totals %+v", got.Shipping, got.Totals)
	}
	c.cart(http.MethodGet, "/store/cart", nil)
	if n := rates.Load(); n != 1 {
		t.Fatalf("UPS asked %d times, want 1 (cached)", n)
	}
	austin["postal_code"] = "78702"
	c.cart(http.MethodPatch, "/store/cart/customer", map[string]any{"address": austin})
	if n := rates.Load(); n != 2 {
		t.Fatalf("UPS asked %d times after the address changed, want 2", n)
	}

	rec := c.do(http.MethodPost, "/store/checkout", map[string]any{"expected_total": got.Totals.Total})
	if rec.Code != http.StatusCreated {
		t.Fatalf("checkout %d: %s", rec.Code, rec.Body)
	}
	var method string
	var shippingCents, voShipping, voTotal, voCommission int64
	if err := d.Pool.QueryRow(ctx, `SELECT o.shipping_method, o.shipping_cents, vo.shipping_cents, vo.total_cents, vo.commission_cents
		FROM orders o JOIN vendor_orders vo ON vo.order_id = o.id`).Scan(&method, &shippingCents, &voShipping, &voTotal, &voCommission); err != nil {
		t.Fatal(err)
	}
	if method != "ups" || shippingCents != 1290 || voShipping != 1290 || voTotal != got.Totals.Total {
		t.Fatalf("order: %s %d %d %d", method, shippingCents, voShipping, voTotal)
	}
	if voCommission*10000 > (voTotal-voShipping)*10000 { // commission is on products only
		t.Fatalf("commission %d", voCommission)
	}

	// UPS goes down after the shopper picked it: the cart falls back to COD and
	// says so; checking out with the total shown places a COD order (no 409 loop).
	c.cart(http.MethodPost, "/store/cart/items", addReq{c.variant("french-terry-crewneck", "L"), 1})
	c.cart(http.MethodPatch, "/store/cart/customer", map[string]any{"email": "ada@example.com", "name": "Ada", "address": austin})
	c.cart(http.MethodPut, "/store/cart/shipping", map[string]string{"method": "ups"})
	upsDown.Store(true)
	austin["postal_code"] = "78703"
	got = c.cart(http.MethodPatch, "/store/cart/customer", map[string]any{"address": austin})
	if got.Shipping.Method != cart.MethodCOD || got.Totals.Shipping != 300 || len(got.Errors) != 1 || got.Errors[0].Code != cart.ErrShippingChanged {
		t.Fatalf("fallback: %+v errors %+v", got.Shipping, got.Errors)
	}
	if rec := c.do(http.MethodPost, "/store/checkout", map[string]any{"expected_total": got.Totals.Total}); rec.Code != http.StatusCreated {
		t.Fatalf("checkout after fallback %d: %s", rec.Code, rec.Body)
	}
	if err := d.Pool.QueryRow(ctx, `SELECT shipping_method, shipping_cents FROM orders ORDER BY created_at DESC LIMIT 1`).Scan(&method, &shippingCents); err != nil {
		t.Fatal(err)
	}
	if method != "cod" || shippingCents != 300 {
		t.Fatalf("fallback order: %s %d", method, shippingCents)
	}
}

// TestCartDeliveryArea: a cart from a vendor with two fees lists both, charges
// nothing until the shopper picks, and keeps the area when it is left out.
func TestCartDeliveryArea(t *testing.T) {
	d := testutil.NewDeps(t)
	c := &client{t: t, e: server.New(d)}
	put := func(body map[string]string) cart.Cart { return c.cart(http.MethodPut, "/store/cart/shipping", body) }
	got := c.cart(http.MethodPost, "/store/cart/items", addReq{c.variant("white-tee", "M"), 1}) // Yangla: Rs 100 inside, Rs 200 outside
	if len(got.Shipping.Options) != 2 || got.Shipping.Area != nil || got.Totals.Shipping != 0 || !got.NeedsArea() {
		t.Fatalf("before picking: %+v totals %+v", got.Shipping, got.Totals)
	}

	if got = put(map[string]string{"method": "cod"}); got.Shipping.Area != nil || got.Totals.Shipping != 0 {
		t.Fatalf("method only: %+v", got.Shipping)
	}
	got = put(map[string]string{"method": "cod", "area": "outside_valley"})
	if got.Shipping.Area == nil || *got.Shipping.Area != cart.AreaOutsideValley || got.Totals.Shipping != 20000 || got.Vendors[0].Shipping != 20000 {
		t.Fatalf("outside: %+v totals %+v", got.Shipping, got.Totals)
	}
	for _, area := range []string{"mars", ""} {
		e := c.fail(http.MethodPut, "/store/cart/shipping", map[string]string{"method": "cod", "area": area}, http.StatusUnprocessableEntity, "validation_failed")
		if e.Fields["area"] != "Choose inside or outside Kathmandu Valley." {
			t.Fatalf("area %q: %+v", area, e)
		}
	}
	if got = put(map[string]string{"method": "cod"}); got.Shipping.Area == nil || *got.Shipping.Area != cart.AreaOutsideValley {
		t.Fatalf("a left out area keeps the stored one: %+v", got.Shipping)
	}
	if got = put(map[string]string{"method": "cod", "area": "inside_valley"}); got.Totals.Shipping != 10000 {
		t.Fatalf("inside: %+v", got.Totals)
	}

	// The vendor goes back to one fee: the stored area no longer counts.
	if _, err := d.Pool.Exec(t.Context(), "UPDATE vendors SET cod_fee_cents = 7000, outside_valley_fee_cents = NULL WHERE slug = 'yangla-clothing'"); err != nil {
		t.Fatal(err)
	}
	if got = c.cart(http.MethodGet, "/store/cart", nil); len(got.Shipping.Options) != 1 || got.Shipping.Area != nil || got.Totals.Shipping != 7000 {
		t.Fatalf("one fee again: %+v totals %+v", got.Shipping, got.Totals)
	}

	// COD not possible for the item: refused for either area.
	if _, err := d.Pool.Exec(t.Context(), "UPDATE vendors SET outside_valley_fee_cents = 9000, cod_enabled = false WHERE slug = 'yangla-clothing'"); err != nil {
		t.Fatal(err)
	}
	c.fail(http.MethodPut, "/store/cart/shipping", map[string]string{"method": "cod", "area": "outside_valley"}, http.StatusConflict, cart.ErrShippingUnavailable)
}
