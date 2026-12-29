package cart_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/address"
	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
	"github.com/admondtamang/simple-ecommerce/backend/internal/server"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/labstack/echo/v4"
)

type apiError struct {
	Code    string            `json:"code"`
	Message string            `json:"message"`
	Fields  map[string]string `json:"fields"`
	Cart    *cart.Cart        `json:"cart"`
}

type client struct {
	t     *testing.T
	e     *echo.Echo
	token string
}

func newClient(t *testing.T) *client {
	t.Helper()
	return &client{t: t, e: server.New(testutil.NewDeps(t))}
}

// do sends a request with the client's cart token and remembers any token
// the server returns.
func (c *client) do(method, path string, body any) *httptest.ResponseRecorder {
	c.t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			c.t.Fatal(err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	if c.token != "" {
		req.Header.Set(cart.TokenHeader, c.token)
	}
	rec := httptest.NewRecorder()
	c.e.ServeHTTP(rec, req)
	if tok := rec.Header().Get(cart.TokenHeader); tok != "" {
		c.token = tok
	}
	return rec
}

func (c *client) cart(method, path string, body any) cart.Cart {
	c.t.Helper()
	rec := c.do(method, path, body)
	if rec.Code != http.StatusOK {
		c.t.Fatalf("%s %s: status %d: %s", method, path, rec.Code, rec.Body)
	}
	var out cart.Cart
	decode(c.t, rec, &out)
	return out
}

func (c *client) fail(method, path string, body any, status int, code string) apiError {
	c.t.Helper()
	rec := c.do(method, path, body)
	var out apiError
	decode(c.t, rec, &out)
	if rec.Code != status || out.Code != code {
		c.t.Fatalf("%s %s: want %d %s, got %d %s", method, path, status, code, rec.Code, rec.Body)
	}
	return out
}

// variant looks up a seeded variant id through the catalog API.
func (c *client) variant(slug, size string) string {
	c.t.Helper()
	rec := c.do(http.MethodGet, "/store/products/"+slug, nil)
	var p struct {
		Variants []struct {
			ID   string `json:"id"`
			Size string `json:"size"`
		} `json:"variants"`
	}
	decode(c.t, rec, &p)
	for _, v := range p.Variants {
		if v.Size == size {
			return v.ID
		}
	}
	c.t.Fatalf("variant %s/%s not found", slug, size)
	return ""
}

func decode(t *testing.T, rec *httptest.ResponseRecorder, v any) {
	t.Helper()
	if err := json.Unmarshal(rec.Body.Bytes(), v); err != nil {
		t.Fatalf("decode %q: %v", rec.Body, err)
	}
}

type addReq struct {
	VariantID string `json:"variant_id"`
	Quantity  int    `json:"quantity"`
}

func TestGetCartWithoutTokenIsEmpty(t *testing.T) {
	c := newClient(t)
	c.token = "does-not-exist"
	rec := c.do(http.MethodGet, "/store/cart", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d", rec.Code)
	}
	if h := rec.Header().Get(cart.TokenHeader); h != "" {
		t.Fatalf("unknown token must not get a cart token, got %q", h)
	}
	var got cart.Cart
	decode(t, rec, &got)
	if got.Version != 0 || len(got.Items) != 0 || got.Totals.Total != 0 || got.Coupon != nil {
		t.Fatalf("want empty cart, got %+v", got)
	}
}

func TestAddItemCreatesCartAndSumsQuantities(t *testing.T) {
	c := newClient(t)
	hoodieM := c.variant("everyday-pullover-hoodie", "M")

	got := c.cart(http.MethodPost, "/store/cart/items", addReq{hoodieM, 1})
	if c.token == "" {
		t.Fatal("adding to a new cart must return a Cart-Token")
	}
	firstToken := c.token
	if len(got.Items) != 1 || got.Items[0].Quantity != 1 || got.Totals.Subtotal != 7400 {
		t.Fatalf("after first add: %+v", got)
	}

	got = c.cart(http.MethodPost, "/store/cart/items", addReq{hoodieM, 2})
	if c.token != firstToken {
		t.Fatal("existing cart must keep its token")
	}
	if len(got.Items) != 1 || got.Items[0].Quantity != 3 || got.ItemCount != 3 || got.Totals.Total != 22200 {
		t.Fatalf("after second add: %+v", got)
	}

	// The cart persists and GET returns the same view.
	again := c.cart(http.MethodGet, "/store/cart", nil)
	if again.Version != got.Version || again.Totals != got.Totals {
		t.Fatalf("GET differs: %+v vs %+v", again, got)
	}
}

func TestAddItemExceedingStock(t *testing.T) {
	c := newClient(t)
	crewM := c.variant("french-terry-crewneck", "M") // stock 1
	c.cart(http.MethodPost, "/store/cart/items", addReq{crewM, 1})

	e := c.fail(http.MethodPost, "/store/cart/items", addReq{crewM, 1}, http.StatusConflict, cart.ErrInsufficientStock)
	if e.Message != "Only 1 left of French Terry Crewneck (M)." {
		t.Fatalf("message: %q", e.Message)
	}
	if e.Cart == nil || len(e.Cart.Items) != 1 || e.Cart.Items[0].Quantity != 1 {
		t.Fatalf("409 must carry the current cart: %+v", e.Cart)
	}
}

func TestAddUnavailableVariant(t *testing.T) {
	c := newClient(t)
	teeXL := c.variant("heavyweight-boxy-tee", "XL") // stock 0
	e := c.fail(http.MethodPost, "/store/cart/items", addReq{teeXL, 1}, http.StatusConflict, cart.ErrUnavailable)
	if e.Cart == nil {
		t.Fatal("409 must carry a cart")
	}
	if c.token != "" {
		t.Fatal("a failed add must not create a cart")
	}
}

// A cart holds one currency: another one is refused until the shopper starts a new cart.
func TestAddOtherCurrency(t *testing.T) {
	type replaceReq struct {
		addReq
		Replace bool `json:"replace_cart"`
	}
	d := testutil.NewDeps(t)
	c := &client{t: t, e: server.New(d)}
	hoodie, tee := c.variant("everyday-pullover-hoodie", "M"), c.variant("white-tee", "M")
	c.cart(http.MethodPost, "/store/cart/items", addReq{hoodie, 2}) // 14800
	c.cart(http.MethodPost, "/store/cart/coupon", map[string]string{"code": "WINTER20"})
	c.cart(http.MethodPatch, "/store/cart/customer", map[string]any{"email": "ada@example.com"})

	e := c.fail(http.MethodPost, "/store/cart/items", addReq{tee, 1}, http.StatusConflict, cart.ErrCurrencyMismatch)
	if e.Message != "Your cart is in USD. Finish that order first, or start a new cart in NPR." {
		t.Fatalf("message: %q", e.Message)
	}
	if e.Cart == nil || len(e.Cart.Items) != 1 || e.Cart.Totals.Subtotal != 14800 {
		t.Fatalf("409 must carry the current cart: %+v", e.Cart)
	}
	// An item that can't be bought does not empty the cart.
	c.fail(http.MethodPost, "/store/cart/items", replaceReq{addReq{c.variant("white-tee", "S"), 1}, true}, http.StatusConflict, cart.ErrUnavailable)
	if got := c.cart(http.MethodGet, "/store/cart", nil); len(got.Items) != 1 || got.ItemCount != 2 {
		t.Fatalf("cart after a refused replace: %+v", got)
	}

	got := c.cart(http.MethodPost, "/store/cart/items", replaceReq{addReq{tee, 2}, true})
	want := cart.Totals{Subtotal: 240000, Total: 240000, Currency: "NPR"}
	if len(got.Items) != 1 || got.Totals != want || got.Customer.Email != "ada@example.com" {
		t.Fatalf("new cart: %+v", got)
	}
	if got.Coupon != nil || len(got.Errors) != 1 || got.Errors[0].Message != "WINTER20 only works on orders in USD." {
		t.Fatalf("the kept coupon must say why it does not apply: %+v", got.Errors)
	}
	c.fail(http.MethodPost, "/store/cart/coupon", map[string]string{"code": "WINTER20"}, http.StatusUnprocessableEntity, cart.ErrCouponInvalid)
	if got = c.cart(http.MethodPost, "/store/cart/coupon", map[string]string{"code": "WELCOME10"}); got.Totals.Discount != 24000 {
		t.Fatalf("percent coupon: %+v", got.Totals)
	}
	// Replacing starts from zero; an empty cart takes either currency.
	if got = c.cart(http.MethodPost, "/store/cart/items", replaceReq{addReq{tee, 1}, true}); got.ItemCount != 1 {
		t.Fatalf("replaced with the same item: %+v", got)
	}
	c.cart(http.MethodDelete, "/store/cart/items/"+got.Items[0].ID.String(), nil)
	if got = c.cart(http.MethodPost, "/store/cart/items", addReq{hoodie, 1}); got.Totals.Currency != "USD" || got.Totals.Subtotal != 7400 {
		t.Fatalf("empty cart: %+v", got.Totals)
	}
	// A price typed in another currency than the vendor's can't be bought.
	if _, err := d.Pool.Exec(t.Context(), "UPDATE products SET currency = 'NPR' WHERE slug = 'washed-twill-cap'"); err != nil {
		t.Fatal(err)
	}
	c.fail(http.MethodPost, "/store/cart/items", addReq{c.variant("washed-twill-cap", "One size"), 1}, http.StatusConflict, cart.ErrUnavailable)
}

func TestAddItemValidation(t *testing.T) {
	c := newClient(t)
	capID := c.variant("washed-twill-cap", "One size")
	c.fail(http.MethodPost, "/store/cart/items", addReq{capID, 0}, http.StatusUnprocessableEntity, "validation_failed")
	c.fail(http.MethodPost, "/store/cart/items", addReq{capID, 100}, http.StatusUnprocessableEntity, "validation_failed")
	c.fail(http.MethodPost, "/store/cart/items", addReq{"00000000-0000-0000-0000-000000000001", 1}, http.StatusNotFound, "not_found")
}

func TestUpdateAndRemoveItem(t *testing.T) {
	c := newClient(t)
	capID := c.variant("washed-twill-cap", "One size") // stock 25
	tee := c.variant("heavyweight-boxy-tee", "M")
	c.cart(http.MethodPost, "/store/cart/items", addReq{capID, 1})
	got := c.cart(http.MethodPost, "/store/cart/items", addReq{tee, 1})
	capItem := got.Items[0].ID.String()
	v := got.Version

	got = c.cart(http.MethodPatch, "/store/cart/items/"+capItem, map[string]int{"quantity": 4})
	if got.Items[0].Quantity != 4 || got.Totals.Subtotal != 4*2800+3800 {
		t.Fatalf("after update: %+v", got)
	}
	if got.Version <= v {
		t.Fatalf("version must increase: %d -> %d", v, got.Version)
	}

	e := c.fail(http.MethodPatch, "/store/cart/items/"+capItem, map[string]int{"quantity": 26}, http.StatusConflict, cart.ErrInsufficientStock)
	if e.Cart == nil || e.Cart.Items[0].Quantity != 4 {
		t.Fatalf("409 must carry the unchanged cart: %+v", e.Cart)
	}
	c.fail(http.MethodPatch, "/store/cart/items/"+capItem, map[string]int{"quantity": 0}, http.StatusUnprocessableEntity, "validation_failed")

	got = c.cart(http.MethodDelete, "/store/cart/items/"+capItem, nil)
	if len(got.Items) != 1 || got.Totals.Subtotal != 3800 {
		t.Fatalf("after delete: %+v", got)
	}
	c.fail(http.MethodDelete, "/store/cart/items/"+capItem, nil, http.StatusNotFound, "not_found")
	c.fail(http.MethodPatch, "/store/cart/items/not-a-uuid", map[string]int{"quantity": 1}, http.StatusNotFound, "not_found")
}

func TestMutationsWithoutCart(t *testing.T) {
	c := newClient(t)
	c.fail(http.MethodPatch, "/store/cart/items/00000000-0000-0000-0000-000000000001", map[string]int{"quantity": 1}, http.StatusNotFound, "cart_not_found")
	c.fail(http.MethodPost, "/store/cart/coupon", map[string]string{"code": "WELCOME10"}, http.StatusNotFound, "cart_not_found")
	c.token = "bogus"
	c.fail(http.MethodPatch, "/store/cart/customer", map[string]string{"name": "x"}, http.StatusNotFound, "cart_not_found")
}

func TestApplyCoupon(t *testing.T) {
	c := newClient(t)
	hoodie := c.variant("everyday-pullover-hoodie", "M")
	c.cart(http.MethodPost, "/store/cart/items", addReq{hoodie, 2}) // 14800

	got := c.cart(http.MethodPost, "/store/cart/coupon", map[string]string{"code": "  welcome10 "})
	want := cart.Totals{Subtotal: 14800, Discount: 1480, Shipping: 0, Total: 13320, Currency: "USD"}
	if got.Totals != want {
		t.Fatalf("totals: got %+v want %+v", got.Totals, want)
	}
	if got.Coupon == nil || got.Coupon.Code != "WELCOME10" || got.Coupon.Discount != 1480 {
		t.Fatalf("coupon: %+v", got.Coupon)
	}
	if len(got.Vendors) != 1 || got.Vendors[0].Subtotal != 14800 {
		t.Fatalf("vendors: %+v", got.Vendors)
	}

	got = c.cart(http.MethodDelete, "/store/cart/coupon", nil)
	if got.Coupon != nil || got.Totals.Discount != 0 || got.Totals.Total != 14800 {
		t.Fatalf("after removing coupon: %+v", got)
	}
}

func TestCouponErrors(t *testing.T) {
	c := newClient(t)
	tee := c.variant("heavyweight-boxy-tee", "M")
	c.cart(http.MethodPost, "/store/cart/items", addReq{tee, 1}) // 3800

	e := c.fail(http.MethodPost, "/store/cart/coupon", map[string]string{"code": "FALL15"}, http.StatusUnprocessableEntity, cart.ErrCouponExpired)
	if e.Cart == nil || e.Cart.Coupon != nil {
		t.Fatalf("expired coupon must not attach: %+v", e.Cart)
	}
	e = c.fail(http.MethodPost, "/store/cart/coupon", map[string]string{"code": "WINTER20"}, http.StatusUnprocessableEntity, cart.ErrCouponMinSubtotal)
	if e.Message != "WINTER20 needs a subtotal of $100.00." {
		t.Fatalf("message: %q", e.Message)
	}
	c.fail(http.MethodPost, "/store/cart/coupon", map[string]string{"code": "NOPE"}, http.StatusUnprocessableEntity, cart.ErrCouponInvalid)

	got := c.cart(http.MethodGet, "/store/cart", nil)
	if got.Coupon != nil || got.Totals.Discount != 0 || len(got.Errors) != 0 {
		t.Fatalf("rejected coupons must leave the cart untouched: %+v", got)
	}
}

func TestUpdateCustomer(t *testing.T) {
	c := newClient(t)
	capID := c.variant("washed-twill-cap", "One size")
	c.cart(http.MethodPost, "/store/cart/items", addReq{capID, 1})

	c.cart(http.MethodPatch, "/store/cart/customer", map[string]any{
		"email": "ada@example.com", "name": "Ada Lovelace",
		"address": map[string]string{"line1": "1 Main St", "city": "Austin", "state": "TX", "postal_code": "78701", "country_code": "us"},
	})
	got := c.cart(http.MethodPatch, "/store/cart/customer", map[string]any{"phone": "+1 555 0100", "note": "Leave at door"})

	want := cart.Customer{
		Email: "ada@example.com", Name: "Ada Lovelace", Phone: "+1 555 0100", Note: "Leave at door",
		Address: &address.Address{Line1: "1 Main St", City: "Austin", State: "TX", StateCode: "TX", PostalCode: "78701",
			CountryCode: "US", Provider: address.ProviderManual, Formatted: "1 Main St, Austin, TX 78701, US"},
	}
	persisted := c.cart(http.MethodGet, "/store/cart", nil)
	for _, cust := range []cart.Customer{got.Customer, persisted.Customer} {
		if cust.Email != want.Email || cust.Name != want.Name || cust.Phone != want.Phone || cust.Note != want.Note ||
			cust.Address == nil || *cust.Address != *want.Address {
			t.Fatalf("customer: got %+v want %+v", cust, want)
		}
	}

	e := c.fail(http.MethodPatch, "/store/cart/customer", map[string]any{"email": "not-an-email"}, http.StatusUnprocessableEntity, "validation_failed")
	if e.Fields["email"] == "" {
		t.Fatalf("want email field error: %+v", e)
	}
	long := string(bytes.Repeat([]byte("x"), 501))
	e = c.fail(http.MethodPatch, "/store/cart/customer", map[string]any{"note": long}, http.StatusUnprocessableEntity, "validation_failed")
	if e.Fields["note"] == "" {
		t.Fatalf("want note field error: %+v", e)
	}
}
