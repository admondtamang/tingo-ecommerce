package checkout_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
	"github.com/admondtamang/simple-ecommerce/backend/internal/checkout"
	"github.com/admondtamang/simple-ecommerce/backend/internal/server"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
)

// Yangla charges Rs 100 inside Kathmandu Valley and Rs 200 outside (seed): an
// order needs the area, and keeps it with the fee that was shown.
func TestCheckoutDeliveryArea(t *testing.T) {
	d := testutil.NewDeps(t)
	e := server.New(d)
	owner, path := yanglaOwner(t, d, e)
	vendor := strings.TrimSuffix(path, "/currency")
	token, c := newCart(t, d, "", line{"white-tee", "M", 1})
	pick := func(token, area string) {
		t.Helper()
		if r := do(e, http.MethodPut, "/store/cart/shipping", token, map[string]string{"method": "cod", "area": area}); r.status != http.StatusOK {
			t.Fatalf("pick %s: %d %s", area, r.status, r.body)
		}
	}

	// ── No area: refused, together with the other fields ──────────
	body := validBody()
	body["name"] = ""
	res := checkoutRaw(t, d, e, token, c, body)
	f := res.apiError(t).Fields
	if res.status != http.StatusUnprocessableEntity || len(f) != 2 || f["name"] == "" || f["delivery_area"] != "Choose inside or outside Kathmandu Valley." {
		t.Fatalf("no area, no name: %d %s", res.status, res.body)
	}
	res = checkoutReq(e, token, validBody())
	if f := res.apiError(t).Fields; res.status != http.StatusUnprocessableEntity || len(f) != 1 || f["delivery_area"] == "" {
		t.Fatalf("no area: %d %s", res.status, res.body)
	}

	// ── The vendor changes the fee after the shopper saw the total ─
	pick(token, cart.AreaOutsideValley)
	seen := cartView(t, d, c).Totals.Total
	testutil.Expect(t, owner.Do(http.MethodPut, vendor+"/shipping", map[string]any{"cod_fee_cents": 10000, "outside_valley_fee_cents": 25000, "shipping_carrier": ""}), http.StatusOK)
	res = do(e, http.MethodPost, "/store/checkout", token, map[string]any{"expected_total": seen})
	if err := res.apiError(t); seen != 140000 || res.status != http.StatusConflict || err.Code != checkout.ErrTotalChanged ||
		err.Cart == nil || err.Cart.Totals.Total != 145000 {
		t.Fatalf("fee changed: saw %d, got %d %s", seen, res.status, res.body)
	}

	// ── The order keeps the area and the fee ──────────────────────
	res = checkoutReq(e, token, validBody())
	if res.status != http.StatusCreated {
		t.Fatalf("checkout: %d %s", res.status, res.body)
	}
	o := res.order(t)
	want := cart.Totals{Subtotal: 120000, Shipping: 25000, Total: 145000, Currency: "NPR"}
	if o.DeliveryArea == nil || *o.DeliveryArea != cart.AreaOutsideValley || o.Totals != want ||
		o.VendorOrders[0].Shipping != 25000 || o.VendorOrders[0].Total != 145000 {
		t.Fatalf("order %s", res.body)
	}
	if n := count(t, d, `SELECT count(*) FROM orders o JOIN vendor_orders vo ON vo.order_id = o.id
		WHERE o.delivery_area = 'outside_valley' AND o.shipping_cents = 25000 AND vo.shipping_cents = 25000 AND vo.total_cents = 145000
		  AND vo.commission_cents = 12000`); n != 1 { // 10% of the tee, not of the delivery fee
		t.Fatalf("stored orders = %d", n)
	}
	type adminOrder struct {
		ID           string  `json:"id"`
		DeliveryArea *string `json:"delivery_area"`
	}
	adminOrders := func() []adminOrder {
		var out []adminOrder
		for _, row := range testutil.Decode[struct{ Items []adminOrder }](t, owner.Do(http.MethodGet, vendor+"/orders", nil)).Items {
			out = append(out, testutil.Decode[adminOrder](t, owner.Do(http.MethodGet, vendor+"/orders/"+row.ID, nil)))
		}
		return out
	}
	if got := adminOrders(); len(got) != 1 || got[0].DeliveryArea == nil || *got[0].DeliveryArea != cart.AreaOutsideValley {
		t.Fatalf("admin order %+v", got)
	}

	// ── One fee again: an area left on the cart is not stored ─────
	token, _ = newCart(t, d, "", line{"white-tee", "M", 1})
	pick(token, cart.AreaInsideValley)
	testutil.Expect(t, owner.Do(http.MethodPut, vendor+"/shipping", map[string]any{"cod_fee_cents": 5000, "shipping_carrier": ""}), http.StatusOK)
	res = checkoutReq(e, token, validBody())
	if res.status != http.StatusCreated || !strings.Contains(string(res.body), `"delivery_area":null`) || res.order(t).Totals.Shipping != 5000 {
		t.Fatalf("one fee: %d %s", res.status, res.body)
	}
	if got := adminOrders(); len(got) != 2 || got[0].DeliveryArea != nil {
		t.Fatalf("admin orders %+v", got)
	}
}

// The area a guest picked survives signing in; one already on the account cart wins.
func TestSignInMergeKeepsArea(t *testing.T) {
	d := testutil.NewDeps(t)
	e := server.New(d)
	tee := map[string]any{"variant_id": variantID(t, d, "white-tee", "M"), "quantity": 1}
	for _, tt := range []struct{ guest, want string }{
		{cart.AreaOutsideValley, cart.AreaOutsideValley},
		{cart.AreaInsideValley, cart.AreaOutsideValley}, // the account cart has the first one by now
	} {
		shop := testutil.NewClient(t, e)
		r := shop.Do(http.MethodPost, "/store/cart/items", tee)
		testutil.Expect(t, r, http.StatusOK)
		shop.Headers[cart.TokenHeader] = r.Headers.Get(cart.TokenHeader)
		testutil.Expect(t, shop.Do(http.MethodPut, "/store/cart/shipping", map[string]string{"method": "cod", "area": tt.guest}), http.StatusOK)
		signIn(t, shop, "shopper@tingo.store")
		if c := testutil.Decode[cart.Cart](t, shop.Do(http.MethodGet, "/store/cart", nil)); c.Shipping.Area == nil || *c.Shipping.Area != tt.want {
			t.Fatalf("guest picked %s: %+v", tt.guest, c.Shipping)
		}
	}
}
