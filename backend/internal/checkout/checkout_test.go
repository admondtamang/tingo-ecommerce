package checkout_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
	"github.com/admondtamang/simple-ecommerce/backend/internal/checkout"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/server"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/google/uuid"
	"github.com/labstack/echo/v4"
)

// ── helpers ─────────────────────────────────────────────────────────

type line struct {
	slug, size string
	qty        int32
}

func variantID(t *testing.T, d app.Deps, slug, size string) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	err := d.Pool.QueryRow(context.Background(),
		`SELECT pv.id FROM product_variants pv JOIN products p ON p.id = pv.product_id
		 WHERE p.slug = $1 AND pv.size = $2`, slug, size).Scan(&id)
	if err != nil {
		t.Fatalf("variant %s/%s: %v", slug, size, err)
	}
	return id
}

func stock(t *testing.T, d app.Deps, id uuid.UUID) int {
	t.Helper()
	var n int
	if err := d.Pool.QueryRow(context.Background(), `SELECT stock FROM product_variants WHERE id = $1`, id).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func count(t *testing.T, d app.Deps, sql string, args ...any) int {
	t.Helper()
	var n int
	if err := d.Pool.QueryRow(context.Background(), sql, args...).Scan(&n); err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
	return n
}

// newCart creates a guest cart directly in the database and returns its raw token.
func newCart(t *testing.T, d app.Deps, coupon string, lines ...line) (string, db.Cart) {
	t.Helper()
	ctx := context.Background()
	raw, hash, err := cart.NewToken()
	if err != nil {
		t.Fatal(err)
	}
	c, err := d.Q.CreateGuestCart(ctx, hash)
	if err != nil {
		t.Fatal(err)
	}
	for _, l := range lines {
		if _, err := d.Q.UpsertCartItem(ctx, db.UpsertCartItemParams{
			CartID: c.ID, VariantID: variantID(t, d, l.slug, l.size), Quantity: l.qty,
		}); err != nil {
			t.Fatal(err)
		}
	}
	if coupon != "" {
		cp, err := d.Q.GetCouponByCode(ctx, coupon)
		if err != nil {
			t.Fatal(err)
		}
		if err := d.Q.SetCartCoupon(ctx, db.SetCartCouponParams{ID: c.ID, CouponID: uuid.NullUUID{UUID: cp.ID, Valid: true}}); err != nil {
			t.Fatal(err)
		}
	}
	return raw, c
}

func cartView(t *testing.T, d app.Deps, c db.Cart) cart.Cart {
	t.Helper()
	ctx := context.Background()
	fresh, err := d.Q.LockCart(ctx, c.ID) // plain read outside a tx
	if err != nil {
		t.Fatal(err)
	}
	v, _, err := cart.Load(ctx, d.Q, fresh, time.Now(), cart.Rates{})
	if err != nil {
		t.Fatal(err)
	}
	return v
}

type response struct {
	status int
	body   []byte
}

func (r response) order(t *testing.T) checkout.Order {
	t.Helper()
	var o checkout.Order
	if err := json.Unmarshal(r.body, &o); err != nil {
		t.Fatalf("decode order: %v (%s)", err, r.body)
	}
	return o
}

type apiError struct {
	Code    string            `json:"code"`
	Message string            `json:"message"`
	Fields  map[string]string `json:"fields"`
	Cart    *cart.Cart        `json:"cart"`
}

func (r response) apiError(t *testing.T) apiError {
	t.Helper()
	var e apiError
	if err := json.Unmarshal(r.body, &e); err != nil {
		t.Fatalf("decode error: %v (%s)", err, r.body)
	}
	return e
}

func do(e *echo.Echo, method, path, token string, body any) response {
	var buf bytes.Buffer
	if body != nil {
		_ = json.NewEncoder(&buf).Encode(body)
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	if token != "" {
		req.Header.Set(cart.TokenHeader, token)
	}
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return response{rec.Code, rec.Body.Bytes()}
}

// validBody is the customer as the checkout form saves it on the cart.
func validBody() map[string]any {
	return map[string]any{
		"email": "ada@example.com",
		"name":  "Ada Lovelace",
		"address": map[string]string{"line1": "12 Analytical St", "city": "Portland", "state": "OR",
			"postal_code": "97201", "country_code": "US"},
		"note": "Leave at the door",
	}
}

// checkoutReq saves body as the cart's customer (PATCH /store/cart/customer),
// then checks out with the total the cart shows. A string body is posted as is.
func checkoutReq(e *echo.Echo, token string, body any) response {
	if s, ok := body.(string); ok {
		return do(e, http.MethodPost, "/store/checkout", token, s)
	}
	do(e, http.MethodPatch, "/store/cart/customer", token, body) // 404 without a cart: fine
	var view cart.Cart
	_ = json.Unmarshal(do(e, http.MethodGet, "/store/cart", token, nil).body, &view)
	return do(e, http.MethodPost, "/store/checkout", token, map[string]any{"expected_total": view.Totals.Total})
}

// checkoutRaw stores customer on the cart as is (skipping the cart's own
// checks), then checks out: for checkout's validation.
func checkoutRaw(t *testing.T, d app.Deps, e *echo.Echo, token string, c db.Cart, customer map[string]any) response {
	t.Helper()
	raw, _ := json.Marshal(customer)
	if err := d.Q.SetCartCustomer(context.Background(), db.SetCartCustomerParams{ID: c.ID, Customer: raw}); err != nil {
		t.Fatal(err)
	}
	return do(e, http.MethodPost, "/store/checkout", token, map[string]any{"expected_total": cartView(t, d, c).Totals.Total})
}

// ── tests ───────────────────────────────────────────────────────────

func TestCheckoutHappyPath(t *testing.T) {
	d := testutil.NewDeps(t)
	e := server.New(d)
	ctx := context.Background()

	hoodie := variantID(t, d, "everyday-pullover-hoodie", "M")
	tee := variantID(t, d, "heavyweight-boxy-tee", "L")
	hoodieStock, teeStock := stock(t, d, hoodie), stock(t, d, tee)
	before, err := d.Q.GetCouponByCode(ctx, "WELCOME10")
	if err != nil {
		t.Fatal(err)
	}

	token, c := newCart(t, d, "WELCOME10",
		line{"everyday-pullover-hoodie", "M", 1}, line{"heavyweight-boxy-tee", "L", 1})
	view := cartView(t, d, c)
	if view.Coupon == nil || view.Totals.Discount == 0 {
		t.Fatalf("expected WELCOME10 applied, got %+v", view.Totals)
	}

	res := checkoutReq(e, token, validBody())
	if res.status != http.StatusCreated {
		t.Fatalf("status %d: %s", res.status, res.body)
	}
	o := res.order(t)

	if o.Totals != view.Totals {
		t.Errorf("order totals %+v != cart totals %+v", o.Totals, view.Totals)
	}
	if !strings.HasPrefix(o.Number, "TG-") || o.AccessKey == "" {
		t.Errorf("number %q access key %q", o.Number, o.AccessKey)
	}
	if o.PaymentMethod != "cod" || o.PaymentStatus != "pending_collection" {
		t.Errorf("payment %s/%s", o.PaymentMethod, o.PaymentStatus)
	}
	if o.CouponCode == nil || *o.CouponCode != "WELCOME10" {
		t.Errorf("coupon code %v", o.CouponCode)
	}
	if len(o.Items) != 2 {
		t.Fatalf("items: %+v", o.Items)
	}
	for _, it := range o.Items {
		if it.Vendor.Name == "" || it.LineTotal != it.UnitPrice*int64(it.Quantity) {
			t.Errorf("item %+v", it)
		}
	}
	if len(o.VendorOrders) != 2 {
		t.Fatalf("vendor orders: %+v", o.VendorOrders)
	}
	var voTotal int64
	for _, vo := range o.VendorOrders {
		if vo.Status != "pending" {
			t.Errorf("vendor order status %s", vo.Status)
		}
		voTotal += vo.Total
	}
	if voTotal != o.Totals.Total {
		t.Errorf("vendor totals sum %d != order total %d", voTotal, o.Totals.Total)
	}
	if got := count(t, d, `SELECT COALESCE(sum(discount_cents),0)::int FROM vendor_orders`); int64(got) != o.Totals.Discount {
		t.Errorf("vendor discounts sum %d != order discount %d", got, o.Totals.Discount)
	}
	if n := count(t, d, `SELECT count(*) FROM vendor_orders WHERE total_cents <> subtotal_cents - discount_cents + shipping_cents
	                      OR commission_cents < 0 OR commission_cents > total_cents`); n != 0 {
		t.Errorf("%d inconsistent vendor orders", n)
	}

	// Raw JSON shape: snake_case keys, access_key present on create only.
	var raw map[string]any
	_ = json.Unmarshal(res.body, &raw)
	for _, k := range []string{"number", "email", "phone", "customer_name", "shipping_address", "note",
		"payment_method", "payment_status", "coupon_code", "totals", "items", "vendor_orders", "created_at", "access_key"} {
		if _, ok := raw[k]; !ok {
			t.Errorf("missing key %q", k)
		}
	}

	if got := stock(t, d, hoodie); got != hoodieStock-1 {
		t.Errorf("hoodie stock %d, want %d", got, hoodieStock-1)
	}
	if got := stock(t, d, tee); got != teeStock-1 {
		t.Errorf("tee stock %d, want %d", got, teeStock-1)
	}
	after, _ := d.Q.GetCouponByCode(ctx, "WELCOME10")
	if after.UsedCount != before.UsedCount+1 {
		t.Errorf("used_count %d, want %d", after.UsedCount, before.UsedCount+1)
	}
	if n := count(t, d, `SELECT count(*) FROM carts WHERE id = $1`, c.ID); n != 0 {
		t.Error("cart not deleted")
	}
	if n := count(t, d, `SELECT count(*) FROM outbox WHERE topic = $1`, checkout.TopicOrderConfirmation); n != 1 {
		t.Errorf("customer emails %d, want 1", n)
	}
	knitlab := count(t, d, `SELECT count(*) FROM outbox o JOIN vendors v ON v.id = (o.payload->>'vendor_id')::uuid
	                         WHERE o.topic = $1 AND v.slug = 'knitlab'`, checkout.TopicVendorNewOrder)
	if total := count(t, d, `SELECT count(*) FROM outbox WHERE topic = $1`, checkout.TopicVendorNewOrder); total != 1 || knitlab != 1 {
		t.Errorf("vendor emails total=%d knitlab=%d, want 1/1", total, knitlab)
	}

	// The same token can't be used twice.
	if res := checkoutReq(e, token, validBody()); res.status != http.StatusConflict || res.apiError(t).Code != "cart_empty" {
		t.Errorf("second checkout: %d %s", res.status, res.body)
	}
}

// The confirmation email must link to the site the order was placed on: a
// guest's order key exists only in that site's browser storage.
func TestCheckoutRecordsSite(t *testing.T) {
	const site = "https://vendor.example"
	d := testutil.NewDeps(t)
	d.Cfg.CORSOrigins = append(d.Cfg.CORSOrigins, site)
	e := server.New(d)

	token, _ := newCart(t, d, "", line{"everyday-pullover-hoodie", "M", 1})
	do(e, http.MethodPatch, "/store/cart/customer", token, validBody())
	view := testutil.Decode[cart.Cart](t, testutil.Resp{Body: do(e, http.MethodGet, "/store/cart", token, nil).body})
	body := map[string]any{"expected_total": view.Totals.Total}
	c := testutil.NewClient(t, e)
	c.Headers[cart.TokenHeader] = token

	testutil.Expect(t, c.Do(http.MethodPost, "/store/checkout", body, "Origin", "https://other.example"), http.StatusForbidden)
	testutil.Expect(t, c.Do(http.MethodPost, "/store/checkout", body, "Origin", site), http.StatusCreated)
	if n := count(t, d, `SELECT count(*) FROM outbox WHERE topic = $1 AND payload->>'site' = $2`, checkout.TopicOrderConfirmation, site); n != 1 {
		t.Errorf("confirmations with the site = %d, want 1", n)
	}
}

func TestCheckoutPhoneOnly(t *testing.T) {
	d := testutil.NewDeps(t)
	e := server.New(d)
	token, _ := newCart(t, d, "", line{"everyday-pullover-hoodie", "L", 2})

	body := validBody()
	delete(body, "email")
	body["phone"] = "+1 (503) 555-0100"
	res := checkoutReq(e, token, body)
	if res.status != http.StatusCreated {
		t.Fatalf("status %d: %s", res.status, res.body)
	}
	o := res.order(t)
	if o.Email != nil || o.Phone == nil || o.CouponCode != nil || o.Totals.Discount != 0 {
		t.Errorf("order %+v", o)
	}
	if n := count(t, d, `SELECT count(*) FROM outbox WHERE topic = $1`, checkout.TopicOrderConfirmation); n != 0 {
		t.Errorf("customer emails %d, want 0", n)
	}
	if n := count(t, d, `SELECT count(*) FROM outbox WHERE topic = $1`, checkout.TopicVendorNewOrder); n != 1 {
		t.Errorf("vendor emails %d, want 1", n)
	}
}

func TestCheckoutBillingAddress(t *testing.T) {
	d := testutil.NewDeps(t)
	e := server.New(d)

	// Default: billing is the shipping name and address.
	token, _ := newCart(t, d, "", line{"everyday-pullover-hoodie", "M", 1})
	res := checkoutReq(e, token, validBody())
	if res.status != http.StatusCreated {
		t.Fatalf("status %d: %s", res.status, res.body)
	}
	same := res.order(t)
	want := cart.Billing{Name: same.CustomerName, Address: same.ShippingAddress}
	if same.BillingAddress != want {
		t.Errorf("same-as-shipping billing = %+v, want %+v", same.BillingAddress, want)
	}

	// Separate billing details are stored as given (trimmed).
	token, _ = newCart(t, d, "", line{"everyday-pullover-hoodie", "M", 1})
	body := validBody()
	body["billing"] = map[string]string{"name": " Pat Payer ", "line1": "9 Ledger Rd", "city": "Salem", "state": "OR",
		"postal_code": "97301", "country_code": "US"}
	res = checkoutReq(e, token, body)
	if res.status != http.StatusCreated {
		t.Fatalf("status %d: %s", res.status, res.body)
	}
	got := res.order(t).BillingAddress
	if got.Name != "Pat Payer" || got.Line1 != "9 Ledger Rd" || got.City != "Salem" || got.StateCode != "OR" || got.CountryCode != "US" {
		t.Errorf("billing = %+v", got)
	}
	if n := count(t, d, `SELECT count(*) FROM orders WHERE billing_address->>'city' = 'Salem' AND shipping_address->>'city' = 'Portland'`); n != 1 {
		t.Errorf("stored separate billing rows = %d", n)
	}
}

func TestCheckoutLastUnitConcurrent(t *testing.T) {
	d := testutil.NewDeps(t)
	e := server.New(d)
	crew := variantID(t, d, "french-terry-crewneck", "M")
	if s := stock(t, d, crew); s != 1 {
		t.Fatalf("seed stock %d, want 1", s)
	}

	const n = 20
	tokens := make([]string, n)
	for i := range tokens {
		tokens[i], _ = newCart(t, d, "", line{"french-terry-crewneck", "M", 1})
	}
	results := make([]response, n)
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := range n {
		wg.Go(func() {
			<-start
			results[i] = checkoutReq(e, tokens[i], validBody())
		})
	}
	close(start)
	wg.Wait()

	created, conflicts := 0, 0
	for _, r := range results {
		switch r.status {
		case http.StatusCreated:
			created++
		case http.StatusConflict:
			conflicts++
			if e := r.apiError(t); e.Cart == nil || (e.Code != "insufficient_stock" && e.Code != "cart_invalid") {
				t.Errorf("conflict body: %s", r.body)
			}
		default:
			t.Errorf("unexpected %d: %s", r.status, r.body)
		}
	}
	if created != 1 || conflicts != n-1 {
		t.Errorf("created=%d conflicts=%d", created, conflicts)
	}
	if s := stock(t, d, crew); s != 0 {
		t.Errorf("final stock %d", s)
	}
	if c := count(t, d, `SELECT count(*) FROM orders`); c != 1 {
		t.Errorf("orders %d", c)
	}
	if c := count(t, d, `SELECT count(*) FROM carts`); c != n-1 {
		t.Errorf("carts left %d, want %d", c, n-1)
	}
}

func TestCheckoutLastCouponUseConcurrent(t *testing.T) {
	d := testutil.NewDeps(t)
	e := server.New(d)
	ctx := context.Background()
	if _, err := d.Pool.Exec(ctx, `UPDATE coupons SET max_uses = used_count + 1 WHERE code = 'WELCOME10'`); err != nil {
		t.Fatal(err)
	}
	a, _ := newCart(t, d, "WELCOME10", line{"everyday-pullover-hoodie", "M", 1})
	b, _ := newCart(t, d, "WELCOME10", line{"everyday-pullover-hoodie", "M", 1})

	results := make([]response, 2)
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i, tok := range []string{a, b} {
		wg.Go(func() {
			<-start
			results[i] = checkoutReq(e, tok, validBody())
		})
	}
	close(start)
	wg.Wait()

	var ok, rejected int
	for _, r := range results {
		switch r.status {
		case http.StatusCreated:
			ok++
			if o := r.order(t); o.Totals.Discount == 0 {
				t.Errorf("winner has no discount: %+v", o.Totals)
			}
		case http.StatusConflict:
			rejected++
			if code := r.apiError(t).Code; code != "coupon_exhausted" {
				t.Errorf("loser code %q", code)
			}
		default:
			t.Errorf("unexpected %d: %s", r.status, r.body)
		}
	}
	if ok != 1 || rejected != 1 {
		t.Fatalf("ok=%d rejected=%d", ok, rejected)
	}
	cp, _ := d.Q.GetCouponByCode(ctx, "WELCOME10")
	if cp.MaxUses == nil || cp.UsedCount != *cp.MaxUses {
		t.Errorf("used %d max %v", cp.UsedCount, cp.MaxUses)
	}
	if n := count(t, d, `SELECT count(*) FROM orders`); n != 1 {
		t.Errorf("orders %d", n)
	}
	// The loser's stock reservation was rolled back.
	if s := stock(t, d, variantID(t, d, "everyday-pullover-hoodie", "M")); s != 11 {
		t.Errorf("hoodie M stock %d, want 11", s)
	}
}

func TestCheckoutValidationAndEmptyCart(t *testing.T) {
	d := testutil.NewDeps(t)
	e := server.New(d)
	token, c := newCart(t, d, "", line{"heavyweight-boxy-tee", "M", 1})

	cases := []struct {
		name   string
		mutate func(map[string]any)
		fields []string
	}{
		{"no contact", func(b map[string]any) { delete(b, "email") }, []string{"contact"}},
		{"bad email", func(b map[string]any) { b["email"] = "not-an-email" }, []string{"email"}},
		{"bad phone", func(b map[string]any) { b["phone"] = "12ab" }, []string{"phone"}},
		{"blank fields", func(b map[string]any) {
			b["name"] = ""
			b["address"] = map[string]string{"country_code": "US"}
		}, []string{"name", "address.line1", "address.city", "address.postal_code", "address.state"}},
		{"no address", func(b map[string]any) { delete(b, "address") }, []string{"address.line1"}},
		{"blank billing", func(b map[string]any) {
			b["billing"] = map[string]string{"name": "", "country_code": "US"}
		}, []string{"billing.name", "billing.line1", "billing.city", "billing.postal_code", "billing.state"}},
		{"long note", func(b map[string]any) { b["note"] = strings.Repeat("x", 501) }, []string{"note"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			body := validBody()
			tc.mutate(body)
			res := checkoutRaw(t, d, e, token, c, body)
			if res.status != http.StatusUnprocessableEntity {
				t.Fatalf("status %d: %s", res.status, res.body)
			}
			apiErr := res.apiError(t)
			if apiErr.Code != "validation_failed" || len(apiErr.Fields) != len(tc.fields) {
				t.Fatalf("error %+v", apiErr)
			}
			for _, f := range tc.fields {
				if apiErr.Fields[f] == "" {
					t.Errorf("missing field %q in %v", f, apiErr.Fields)
				}
			}
		})
	}

	if res := checkoutReq(e, token, "{not json"); res.status != http.StatusBadRequest && res.status != http.StatusUnprocessableEntity {
		t.Errorf("garbage body: %d", res.status)
	}

	empty, _ := newCart(t, d, "")
	for name, tok := range map[string]string{"no token": "", "unknown token": "nope", "no items": empty} {
		res := checkoutReq(e, tok, validBody())
		if res.status != http.StatusConflict || res.apiError(t).Code != "cart_empty" {
			t.Errorf("%s: %d %s", name, res.status, res.body)
		}
	}
	if n := count(t, d, `SELECT count(*) FROM orders`); n != 0 {
		t.Errorf("orders %d", n)
	}
}

func TestCheckoutBlockingAndCouponProblems(t *testing.T) {
	d := testutil.NewDeps(t)
	e := server.New(d)

	// More than in stock (crewneck M has 1).
	token, _ := newCart(t, d, "", line{"french-terry-crewneck", "M", 3})
	res := checkoutReq(e, token, validBody())
	if res.status != http.StatusConflict {
		t.Fatalf("status %d: %s", res.status, res.body)
	}
	if apiErr := res.apiError(t); apiErr.Code != "cart_invalid" || apiErr.Cart == nil || len(apiErr.Cart.Errors) == 0 {
		t.Errorf("error %s", res.body)
	}

	// Expired coupon attached: refuse rather than silently charge full price.
	token, _ = newCart(t, d, "FALL15", line{"heavyweight-boxy-tee", "M", 1})
	res = checkoutReq(e, token, validBody())
	if res.status != http.StatusConflict || res.apiError(t).Code != "coupon_expired" || res.apiError(t).Cart == nil {
		t.Errorf("expired coupon: %d %s", res.status, res.body)
	}
	if n := count(t, d, `SELECT count(*) FROM orders`); n != 0 {
		t.Errorf("orders %d", n)
	}
}

func TestGetOrder(t *testing.T) {
	d := testutil.NewDeps(t)
	e := server.New(d)
	token, _ := newCart(t, d, "", line{"everyday-pullover-hoodie", "S", 1})
	created := checkoutReq(e, token, validBody())
	if created.status != http.StatusCreated {
		t.Fatalf("checkout %d: %s", created.status, created.body)
	}
	o := created.order(t)

	res := do(e, http.MethodGet, "/store/orders/"+o.Number+"?key="+o.AccessKey, "", nil)
	if res.status != http.StatusOK {
		t.Fatalf("get %d: %s", res.status, res.body)
	}
	var raw map[string]any
	_ = json.Unmarshal(res.body, &raw)
	if _, ok := raw["access_key"]; ok {
		t.Error("access_key leaked on GET")
	}
	got := res.order(t)
	if got.Number != o.Number || got.Totals != o.Totals || len(got.Items) != len(o.Items) {
		t.Errorf("got %+v", got)
	}

	for name, path := range map[string]string{
		"wrong key":      "/store/orders/" + o.Number + "?key=wrong",
		"no key":         "/store/orders/" + o.Number,
		"unknown number": "/store/orders/TG-1?key=" + o.AccessKey,
	} {
		res := do(e, http.MethodGet, path, "", nil)
		if res.status != http.StatusNotFound || res.apiError(t).Code != "not_found" {
			t.Errorf("%s: %d %s", name, res.status, res.body)
		}
	}
}
