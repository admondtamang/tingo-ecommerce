package checkout_test

import (
	"net/http"
	"strings"
	"sync"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
	"github.com/admondtamang/simple-ecommerce/backend/internal/checkout"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/admondtamang/simple-ecommerce/backend/internal/server"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/google/uuid"
	"github.com/labstack/echo/v4"
)

func signIn(t *testing.T, c *testutil.Client, email string) {
	t.Helper()
	testutil.Expect(t, c.Do(http.MethodPost, "/auth/login", map[string]string{"email": email, "password": "tingo-demo-pass"}), http.StatusOK)
}

// yanglaOwner is a signed-in owner of Yangla (sells in NPR) and the path of its currency.
func yanglaOwner(t *testing.T, d app.Deps, e *echo.Echo) (*testutil.Client, string) {
	t.Helper()
	var id uuid.UUID
	if err := d.Pool.QueryRow(t.Context(), `SELECT id FROM vendors WHERE slug = 'yangla-clothing'`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	c := testutil.NewClient(t, e)
	signIn(t, c, "owner@yangla.store")
	return c, "/admin/vendors/" + id.String() + "/currency"
}

// A guest cart in NPR merged into an account cart in USD: nothing is lost, the
// NPR item is flagged and blocks checkout until it is removed.
func TestSignInMergeKeepsBothCurrencies(t *testing.T) {
	d := testutil.NewDeps(t)
	e := server.New(d)
	other := testutil.NewClient(t, e)
	signIn(t, other, "shopper@tingo.store")
	testutil.Expect(t, other.Do(http.MethodPost, "/store/cart/items",
		map[string]any{"variant_id": variantID(t, d, "everyday-pullover-hoodie", "M"), "quantity": 1}), http.StatusOK)

	shop := testutil.NewClient(t, e)
	r := shop.Do(http.MethodPost, "/store/cart/items", map[string]any{"variant_id": variantID(t, d, "white-tee", "M"), "quantity": 2})
	testutil.Expect(t, r, http.StatusOK)
	shop.Headers[cart.TokenHeader] = r.Headers.Get(cart.TokenHeader)
	signIn(t, shop, "shopper@tingo.store")

	testutil.Expect(t, shop.Do(http.MethodPatch, "/store/cart/customer", validBody()), http.StatusOK)
	c := testutil.Decode[cart.Cart](t, shop.Do(http.MethodGet, "/store/cart", nil))
	want := cart.Totals{Subtotal: 7400, Total: 7400, Currency: "USD"}
	if len(c.Items) != 2 || c.ItemCount != 3 || c.Totals != want {
		t.Fatalf("merged cart = %+v", c)
	}
	tee := c.Items[1]
	if tee.Currency != "NPR" || tee.LineTotal != 240000 || len(c.Errors) != 1 ||
		c.Errors[0].Code != cart.ErrCurrencyMismatch || *c.Errors[0].ItemID != tee.ID {
		t.Fatalf("flagged item = %+v errors %+v", tee, c.Errors)
	}
	r = shop.Do(http.MethodPost, "/store/checkout", map[string]any{"expected_total": c.Totals.Total})
	if r.Code != http.StatusConflict || testutil.ErrorCode(t, r) != checkout.ErrCartInvalid {
		t.Fatalf("mixed checkout: %d %s", r.Code, r.Body)
	}
	testutil.Expect(t, shop.Do(http.MethodDelete, "/store/cart/items/"+tee.ID.String(), nil), http.StatusOK)
	testutil.Expect(t, shop.Do(http.MethodPost, "/store/checkout", map[string]any{"expected_total": c.Totals.Total}), http.StatusCreated)
}

// An order keeps the currency it was placed in, and checkout refuses a total
// the customer saw in another one.
func TestCheckoutCurrency(t *testing.T) {
	d := testutil.NewDeps(t)
	e := server.New(d)
	shop := testutil.NewClient(t, e)
	signIn(t, shop, "shopper@tingo.store")
	testutil.Expect(t, shop.Do(http.MethodPost, "/store/cart/items", map[string]any{"variant_id": variantID(t, d, "white-tee", "M"), "quantity": 1}), http.StatusOK)
	testutil.Expect(t, shop.Do(http.MethodPatch, "/store/cart/customer", validBody()), http.StatusOK)
	testutil.Expect(t, shop.Do(http.MethodPut, "/store/cart/shipping", map[string]string{"method": "cod", "area": "inside_valley"}), http.StatusOK) // Rs 100

	r := shop.Do(http.MethodPost, "/store/checkout", map[string]any{"expected_total": 130000, "expected_currency": "USD"})
	if e := testutil.Decode[apiError](t, r); r.Code != http.StatusConflict || e.Code != checkout.ErrTotalChanged ||
		!strings.Contains(e.Message, "Rs 1,300.") || e.Cart == nil {
		t.Fatalf("other currency: %d %s", r.Code, r.Body)
	}
	r = shop.Do(http.MethodPost, "/store/checkout", map[string]any{"expected_total": 130000, "expected_currency": "NPR"})
	testutil.Expect(t, r, http.StatusCreated)
	o := testutil.Decode[checkout.Order](t, r)
	if o.Totals.Currency != "NPR" || o.Totals.Total != 130000 {
		t.Fatalf("order totals %+v", o.Totals)
	}

	owner, path := yanglaOwner(t, d, e)
	testutil.Expect(t, owner.Do(http.MethodPut, path, map[string]string{"currency": "USD"}), http.StatusOK)
	if got := testutil.Decode[checkout.Order](t, shop.Do(http.MethodGet, "/store/orders/"+o.Number, nil)); got.Totals != o.Totals {
		t.Errorf("order after the vendor's switch: %+v", got.Totals)
	}
	list := testutil.Decode[httpx.ListResponse[checkout.AccountOrder]](t, shop.Do(http.MethodGet, "/store/account/orders", nil)).Items
	if len(list) != 1 || list[0].Currency != "NPR" || list[0].Total != 130000 {
		t.Errorf("account orders %+v", list)
	}
}

// Checkouts racing a switch either place the order as it was shown or are
// refused; no order mixes the old price with the new currency.
func TestCheckoutDuringCurrencySwitch(t *testing.T) {
	d := testutil.NewDeps(t)
	e := server.New(d)
	owner, path := yanglaOwner(t, d, e)
	tee := variantID(t, d, "white-tee", "M")
	before := stock(t, d, tee)

	const n = 20
	tokens := make([]string, n)
	for i := range tokens {
		var c db.Cart
		tokens[i], c = newCart(t, d, "", line{"white-tee", "M", 1})
		if r := do(e, http.MethodPatch, "/store/cart/customer", tokens[i], validBody()); r.status != http.StatusOK {
			t.Fatalf("customer: %d %s", r.status, r.body)
		}
		method, area := cart.MethodCOD, cart.AreaInsideValley // set directly: the route's rate limit is lower than n carts need
		if err := d.Q.SetCartShippingMethod(t.Context(), db.SetCartShippingMethodParams{ID: c.ID, ShippingMethod: &method, DeliveryArea: &area}); err != nil {
			t.Fatal(err)
		}
	}
	results := make([]response, n)
	var switched testutil.Resp
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := range n {
		wg.Go(func() {
			<-start
			results[i] = do(e, http.MethodPost, "/store/checkout", tokens[i], map[string]any{"expected_total": 130000})
		})
	}
	wg.Go(func() {
		<-start
		switched = owner.Do(http.MethodPut, path, map[string]string{"currency": "USD"})
	})
	close(start)
	wg.Wait()

	testutil.Expect(t, switched, http.StatusOK)
	created := 0
	for _, r := range results {
		switch {
		case r.status == http.StatusCreated:
			created++
		case r.status != http.StatusConflict || r.apiError(t).Code != checkout.ErrCartInvalid:
			t.Errorf("unexpected %d: %s", r.status, r.body)
		}
	}
	if n := count(t, d, `SELECT count(*) FROM orders WHERE currency = 'NPR' AND total_cents = 130000`); n != created {
		t.Errorf("NPR orders %d, created %d", n, created)
	}
	if n := count(t, d, `SELECT count(*) FROM orders`); n != created {
		t.Errorf("orders %d, created %d", n, created)
	}
	if s := stock(t, d, tee); s != before-created {
		t.Errorf("stock %d, want %d", s, before-created)
	}
	t.Logf("%d of %d orders placed before the switch", created, n)
}
