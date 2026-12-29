package apiclient_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/apiclient"
	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
	"github.com/admondtamang/simple-ecommerce/backend/internal/checkout"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/notify"
	"github.com/admondtamang/simple-ecommerce/backend/internal/server"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/google/uuid"
	"github.com/labstack/echo/v4"
)

const shop = "https://shop.example"

func setup(t *testing.T) (app.Deps, *echo.Echo) {
	t.Helper()
	d := testutil.NewDeps(t)
	t.Parallel() // after the migration: goose keeps global state
	d.Cfg.StoreURL = "https://tingo.test"
	return d, server.New(d)
}

// website adds one that is on, with both emails, and returns it.
func website(t *testing.T, d app.Deps, change func(*db.CreateApiClientParams)) db.ApiClient {
	t.Helper()
	key, err := apiclient.NewKey()
	if err != nil {
		t.Fatal(err)
	}
	p := db.CreateApiClientParams{Name: "Shop", Key: key, Origins: []string{shop}, EmailCustomer: true, EmailVendor: true, Active: true}
	if change != nil {
		change(&p)
	}
	cl, err := d.Q.CreateApiClient(t.Context(), p)
	if err != nil {
		t.Fatal(err)
	}
	return cl
}

// browser is a page of the website: it sends the key and its address.
func browser(t *testing.T, e *echo.Echo, cl db.ApiClient) *testutil.Client {
	c := testutil.NewClient(t, e)
	c.Headers[apiclient.KeyHeader] = cl.Key
	c.Headers["Origin"] = shop
	return c
}

func variant(t *testing.T, d app.Deps, slug, size string) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	if err := d.Pool.QueryRow(t.Context(), `SELECT pv.id FROM product_variants pv JOIN products p ON p.id = pv.product_id
		WHERE p.slug = $1 AND pv.size = $2`, slug, size).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func count(t *testing.T, d app.Deps, sql string, args ...any) int {
	t.Helper()
	var n int
	if err := d.Pool.QueryRow(context.Background(), sql, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// fill makes a cart that is ready to order, from two vendors, and returns its token and view.
func fill(t *testing.T, d app.Deps, c *testutil.Client) (string, cart.Cart) {
	t.Helper()
	r := c.Do(http.MethodPost, "/v1/cart/items", map[string]any{"variant_id": variant(t, d, "everyday-pullover-hoodie", "M"), "quantity": 1})
	testutil.Expect(t, r, http.StatusOK)
	token := r.Headers.Get(cart.TokenHeader)
	if token == "" {
		t.Fatal("no Cart-Token in the answer")
	}
	testutil.Expect(t, c.Do(http.MethodPost, "/v1/cart/items", map[string]any{"variant_id": variant(t, d, "structured-overshirt", "M"), "quantity": 2}, cart.TokenHeader, token), http.StatusOK)
	testutil.Expect(t, c.Do(http.MethodPatch, "/v1/cart/customer", map[string]any{
		"email": "ada@example.com", "phone": "+1 503 555 0100", "name": "Ada Lovelace",
		"address": map[string]string{"line1": "12 Analytical St", "city": "Portland", "state": "OR", "state_code": "OR", "postal_code": "97201", "country_code": "US"},
	}, cart.TokenHeader, token), http.StatusOK)
	r = c.Do(http.MethodPut, "/v1/cart/shipping", map[string]string{"method": "cod"}, cart.TokenHeader, token)
	testutil.Expect(t, r, http.StatusOK)
	return token, testutil.Decode[cart.Cart](t, r)
}

func place(c *testutil.Client, token string, view cart.Cart) testutil.Resp {
	return c.Do(http.MethodPost, "/v1/checkout", map[string]any{"expected_total": view.Totals.Total, "expected_currency": view.Totals.Currency}, cart.TokenHeader, token)
}

func TestKeyAndOrigin(t *testing.T) {
	d, e := setup(t)
	on := website(t, d, nil)
	off := website(t, d, func(p *db.CreateApiClientParams) { p.Active = false })
	unknown, _ := apiclient.NewKey()

	for name, tc := range map[string]struct {
		key, origin string
		status      int
		code        string
	}{
		"no key":         {"", shop, 401, "invalid_api_key"},
		"not a key":      {"tingo_x", shop, 401, "invalid_api_key"},
		"unknown key":    {unknown, shop, 401, "invalid_api_key"},
		"turned off":     {off.Key, shop, 403, "api_key_off"},
		"other website":  {on.Key, "https://evil.example", 403, "origin_not_allowed"},
		"TINGO's origin": {on.Key, d.Cfg.StoreURL, 403, "origin_not_allowed"},
		"near miss":      {on.Key, shop + ".evil.example", 403, "origin_not_allowed"},
		"sandboxed page": {on.Key, "null", 403, "origin_not_allowed"},
		"its website":    {on.Key, shop, 200, ""},
		"a server":       {on.Key, "", 200, ""},
	} {
		t.Run(name, func(t *testing.T) {
			c := testutil.NewClient(t, e)
			if tc.key != "" {
				c.Headers[apiclient.KeyHeader] = tc.key
			}
			if tc.origin != "" {
				c.Headers["Origin"] = tc.origin
			}
			// Every route is behind the key, writes too.
			for _, r := range []testutil.Resp{c.Do(http.MethodGet, "/v1/products", nil), c.Do(http.MethodGet, "/v1/cart", nil)} {
				testutil.Expect(t, r, tc.status)
				if tc.code != "" && testutil.ErrorCode(t, r) != tc.code {
					t.Errorf("code %s, want %s", testutil.ErrorCode(t, r), tc.code)
				}
				if tc.origin != "" && r.Headers.Get("Access-Control-Allow-Origin") != "*" {
					t.Error("a browser could not read this answer")
				}
			}
		})
	}
	c := testutil.NewClient(t, e)
	for _, rt := range [][2]string{
		{http.MethodGet, "/v1/vendors"}, {http.MethodGet, "/v1/categories"}, {http.MethodGet, "/v1/products/white-tee"},
		{http.MethodPost, "/v1/cart/items"}, {http.MethodPatch, "/v1/cart/items/x"}, {http.MethodDelete, "/v1/cart/items/x"},
		{http.MethodPost, "/v1/cart/coupon"}, {http.MethodDelete, "/v1/cart/coupon"}, {http.MethodPatch, "/v1/cart/customer"},
		{http.MethodGet, "/v1/cart/shipping"}, {http.MethodPut, "/v1/cart/shipping"}, {http.MethodPost, "/v1/checkout"}, {http.MethodGet, "/v1/orders/x"},
	} {
		if r := c.Do(rt[0], rt[1], nil); r.Code != http.StatusUnauthorized {
			t.Errorf("%s %s without a key: %d", rt[0], rt[1], r.Code)
		}
	}
}

func TestPreflightAndCookies(t *testing.T) {
	d, e := setup(t)
	cl := website(t, d, nil)

	req := httptest.NewRequest(http.MethodOptions, "/v1/cart/items", nil)
	req.Header.Set("Origin", "https://anyone.example")
	req.Header.Set("Access-Control-Request-Method", "PATCH")
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	h := rec.Header()
	allowed := strings.ToLower(h.Get("Access-Control-Allow-Headers"))
	if rec.Code != http.StatusNoContent || h.Get("Access-Control-Allow-Origin") != "*" || !strings.Contains(h.Get("Access-Control-Allow-Methods"), "PATCH") {
		t.Errorf("preflight: %d %v", rec.Code, h)
	}
	for _, want := range []string{"api-key", "cart-token", "order-key", "content-type"} {
		if !strings.Contains(allowed, want) {
			t.Errorf("preflight does not allow %s: %q", want, allowed)
		}
	}
	if h.Get("Access-Control-Allow-Credentials") != "" {
		t.Error("/v1 must not accept cookies")
	}
	// The other routes keep their own rule.
	req = httptest.NewRequest(http.MethodOptions, "/store/cart", nil)
	req.Header.Set("Origin", "https://anyone.example")
	rec = httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Errorf("/store allows %q", got)
	}

	// Signed in on TINGO: /v1 does not see it, so it makes a guest cart.
	c := testutil.NewClient(t, e)
	testutil.Expect(t, c.Do(http.MethodPost, "/auth/login", map[string]string{"email": "shopper@tingo.store", "password": "tingo-demo-pass"}), http.StatusOK)
	r := c.Do(http.MethodPost, "/v1/cart/items", map[string]any{"variant_id": variant(t, d, "washed-twill-cap", "One size"), "quantity": 1}, apiclient.KeyHeader, cl.Key, "Origin", shop)
	testutil.Expect(t, r, http.StatusOK)
	if r.Headers.Get(cart.TokenHeader) == "" || count(t, d, `SELECT count(*) FROM carts WHERE user_id IS NULL AND api_client_id = $1`, cl.ID) != 1 {
		t.Error("the TINGO session was used on /v1")
	}
}

func TestCartBelongsToItsWebsite(t *testing.T) {
	d, e := setup(t)
	mine, other := browser(t, e, website(t, d, nil)), browser(t, e, website(t, d, nil))
	token, view := fill(t, d, mine)

	if r := other.Do(http.MethodGet, "/v1/cart", nil, cart.TokenHeader, token); len(testutil.Decode[cart.Cart](t, r).Items) != 0 {
		t.Error("another website can read the cart")
	}
	if r := place(other, token, view); testutil.ErrorCode(t, r) != "cart_empty" {
		t.Errorf("another website's checkout: %d %s", r.Code, r.Body)
	}
	tingo := testutil.NewClient(t, e)
	if r := tingo.Do(http.MethodGet, "/store/cart", nil, cart.TokenHeader, token); len(testutil.Decode[cart.Cart](t, r).Items) != 0 {
		t.Error("TINGO's pages can read the cart")
	}
	// Signing in on TINGO with that token does not take the cart either.
	testutil.Expect(t, tingo.Do(http.MethodPost, "/auth/login", map[string]string{"email": "shopper@tingo.store", "password": "tingo-demo-pass"}, cart.TokenHeader, token), http.StatusOK)
	if r := mine.Do(http.MethodGet, "/v1/cart", nil, cart.TokenHeader, token); len(testutil.Decode[cart.Cart](t, r).Items) != 2 {
		t.Errorf("the cart changed: %s", r.Body)
	}
	// And a cart of TINGO is unknown to /v1.
	r := testutil.NewClient(t, e).Do(http.MethodPost, "/store/cart/items", map[string]any{"variant_id": variant(t, d, "structured-overshirt", "M"), "quantity": 1})
	testutil.Expect(t, r, http.StatusOK)
	if r := mine.Do(http.MethodGet, "/v1/cart", nil, cart.TokenHeader, r.Headers.Get(cart.TokenHeader)); len(testutil.Decode[cart.Cart](t, r).Items) != 0 {
		t.Error("/v1 can read a cart of TINGO")
	}
}

func TestOrderFromTwoVendors(t *testing.T) {
	d, e := setup(t)
	cl := website(t, d, nil)
	c := browser(t, e, cl)
	token, view := fill(t, d, c)

	r := c.Do(http.MethodGet, "/v1/cart/shipping", nil, cart.TokenHeader, token)
	testutil.Expect(t, r, http.StatusOK)
	ship := testutil.Decode[struct {
		Currency string `json:"currency"`
		cart.Shipping
	}](t, r)
	if ship.Currency != "USD" || ship.Method != "cod" || len(ship.Options) != 1 || !ship.Options[0].Available || len(ship.Options[0].Vendors) != 2 {
		t.Errorf("shipping: %s", r.Body)
	}

	r = place(c, token, view)
	testutil.Expect(t, r, http.StatusCreated)
	o := testutil.Decode[checkout.Order](t, r)
	if len(o.VendorOrders) != 2 || o.Totals.Total != view.Totals.Total || o.AccessKey == "" {
		t.Errorf("order: %s", r.Body)
	}
	if n := count(t, d, `SELECT count(*) FROM orders WHERE number = $1 AND api_client_id = $2 AND user_id IS NULL`, o.Number, cl.ID); n != 1 {
		t.Error("the order does not name its website")
	}

	// The order's key is a header; in the address it does not count.
	path := "/v1/orders/" + o.Number
	testutil.Expect(t, c.Do(http.MethodGet, path, nil, apiclient.OrderKeyHeader, o.AccessKey), http.StatusOK)
	testutil.Expect(t, c.Do(http.MethodGet, path, nil), http.StatusNotFound)
	testutil.Expect(t, c.Do(http.MethodGet, path, nil, apiclient.OrderKeyHeader, "wrong"), http.StatusNotFound)
	testutil.Expect(t, c.Do(http.MethodGet, path+"?key="+o.AccessKey, nil), http.StatusNotFound)
}

func TestSameCheckoutTwice(t *testing.T) {
	d, e := setup(t)
	c := browser(t, e, website(t, d, nil))
	hoodie := variant(t, d, "everyday-pullover-hoodie", "M")
	before := count(t, d, `SELECT stock FROM product_variants WHERE id = $1`, hoodie)

	token, view := fill(t, d, c)
	answers := make([]testutil.Resp, 6)
	var wg sync.WaitGroup
	for i := range answers { // at the same moment
		wg.Go(func() { answers[i] = place(c, token, view) })
	}
	wg.Wait()
	answers = append(answers, place(c, token, view)) // and later

	first := testutil.Decode[checkout.Order](t, answers[0])
	for _, r := range answers {
		testutil.Expect(t, r, http.StatusCreated)
		if o := testutil.Decode[checkout.Order](t, r); o.Number != first.Number || o.AccessKey != first.AccessKey || o.AccessKey == "" {
			t.Errorf("got order %s, want %s with the same key", o.Number, first.Number)
		}
	}
	if n := count(t, d, `SELECT count(*) FROM orders`); n != 1 {
		t.Errorf("%d orders, want 1", n)
	}
	if after := count(t, d, `SELECT stock FROM product_variants WHERE id = $1`, hoodie); after != before-1 {
		t.Errorf("stock %d -> %d, want one less", before, after)
	}
	if n := count(t, d, `SELECT count(*) FROM outbox WHERE topic = $1`, checkout.TopicOrderConfirmation); n != 1 {
		t.Errorf("%d confirmations, want 1", n)
	}
	testutil.Expect(t, c.Do(http.MethodGet, "/v1/orders/"+first.Number, nil, apiclient.OrderKeyHeader, first.AccessKey), http.StatusOK)

	// The token starts a new cart afterwards, never adds to the order.
	r := c.Do(http.MethodPost, "/v1/cart/items", map[string]any{"variant_id": hoodie, "quantity": 1}, cart.TokenHeader, token)
	testutil.Expect(t, r, http.StatusOK)
	if next := r.Headers.Get(cart.TokenHeader); next == token || next == "" {
		t.Errorf("the used token was given again: %q", next)
	}
}

func TestOrderLimit(t *testing.T) {
	d, e := setup(t)
	cl := website(t, d, nil)
	c := browser(t, e, cl)
	token, view := fill(t, d, c)
	if _, err := d.Pool.Exec(t.Context(), `INSERT INTO orders (number, access_key_hash, customer_name, phone, shipping_address, billing_address, subtotal_cents, discount_cents, shipping_cents, total_cents, shipping_method, currency, api_client_id)
		SELECT 'TG-L' || n, decode(md5(n::text), 'hex'), 'x', 'x', '{}', '{}', 0, 0, 0, 0, 'cod', 'USD', $1 FROM generate_series(1, $2::int) n`, cl.ID, apiclient.MaxOrdersPerMinute); err != nil {
		t.Fatal(err)
	}
	r := place(c, token, view)
	testutil.Expect(t, r, http.StatusTooManyRequests)
	if testutil.ErrorCode(t, r) != "order_limit" {
		t.Errorf("code: %s", r.Body)
	}
	// Another website is not held up, and the cart is kept.
	c2 := browser(t, e, website(t, d, nil))
	token2, view2 := fill(t, d, c2)
	testutil.Expect(t, place(c2, token2, view2), http.StatusCreated)
	if _, err := d.Pool.Exec(t.Context(), `UPDATE orders SET created_at = now() - interval '2 minutes' WHERE api_client_id = $1`, cl.ID); err != nil {
		t.Fatal(err)
	}
	testutil.Expect(t, place(c, token, view), http.StatusCreated)
}

// One person with the public key must not hold up the website's other visitors.
func TestLimitsArePerVisitor(t *testing.T) {
	d, e := setup(t)
	cl := website(t, d, nil)
	busy, calm := browser(t, e, cl), browser(t, e, cl)
	delete(busy.Headers, "Origin") // a script
	calm.Headers["X-Forwarded-For"] = "203.0.113.7"
	calm.H = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.RemoteAddr = "10.0.0.1:1" // through the proxy, whose word on the visitor's address counts
		e.ServeHTTP(w, r)
	})
	token, view := fill(t, d, calm)
	var limited testutil.Resp
	for range 400 {
		if limited = busy.Do(http.MethodGet, "/v1/categories", nil); limited.Code != http.StatusOK {
			break
		}
	}
	testutil.Expect(t, limited, http.StatusTooManyRequests)
	if testutil.ErrorCode(t, limited) != "rate_limited" {
		t.Errorf("code: %s", limited.Body)
	}
	testutil.Expect(t, calm.Do(http.MethodGet, "/v1/categories", nil), http.StatusOK)
	testutil.Expect(t, place(calm, token, view), http.StatusCreated)
}

type mailbox struct{ sent []notify.Message }

func (m *mailbox) Send(_ context.Context, msg notify.Message) error {
	m.sent = append(m.sent, msg)
	return nil
}

func TestEmailSwitches(t *testing.T) {
	for name, tc := range map[string]struct {
		customer, vendor bool
		orderURL         string
	}{
		"both, own order page": {true, true, "https://shop.example/orders/{number}"},
		"both, no order page":  {true, true, ""},
		"customer only":        {true, false, ""},
		"vendors only":         {false, true, ""},
		"none":                 {false, false, ""},
	} {
		t.Run(name, func(t *testing.T) {
			d, e := setup(t)
			c := browser(t, e, website(t, d, func(p *db.CreateApiClientParams) {
				p.EmailCustomer, p.EmailVendor, p.OrderUrl = tc.customer, tc.vendor, tc.orderURL
			}))
			token, view := fill(t, d, c)
			r := place(c, token, view)
			testutil.Expect(t, r, http.StatusCreated)
			o := testutil.Decode[checkout.Order](t, r)

			// No secret waits in the outbox.
			var payloads string
			if err := d.Pool.QueryRow(t.Context(), `SELECT coalesce(string_agg(payload::text, ' '), '') FROM outbox`).Scan(&payloads); err != nil {
				t.Fatal(err)
			}
			if strings.Contains(payloads, token) || strings.Contains(payloads, o.AccessKey) {
				t.Errorf("a token is in the outbox: %s", payloads)
			}

			m := &mailbox{}
			if _, err := notify.NewProcessor(d, m).ProcessBatch(t.Context()); err != nil {
				t.Fatal(err)
			}
			customer, vendors := 0, 0
			for _, msg := range m.sent {
				if msg.To != "ada@example.com" {
					vendors++
					continue
				}
				customer++
				link := strings.ReplaceAll(tc.orderURL, "{number}", o.Number)
				if has := strings.Contains(msg.HTML, "View your order"); has != (link != "") || !strings.Contains(msg.HTML, link) || !strings.Contains(msg.Text, link) {
					t.Errorf("order link, want %q: %s", link, msg.Text)
				}
				if strings.Contains(msg.HTML, d.Cfg.StoreURL+"/order") || strings.Contains(msg.Text, d.Cfg.StoreURL+"/order") {
					t.Error("the email links to TINGO, where the order does not open")
				}
			}
			if (customer == 1) != tc.customer || (vendors == 2) != tc.vendor || customer+vendors != len(m.sent) {
				t.Errorf("%d customer and %d vendor emails", customer, vendors)
			}

			// Later emails follow the same switch and link: a vendor sends its package.
			var vendorID, packageID uuid.UUID
			if err := d.Pool.QueryRow(t.Context(), `SELECT vo.vendor_id, vo.id FROM vendor_orders vo JOIN vendors v ON v.id = vo.vendor_id WHERE v.slug = 'knitlab'`).Scan(&vendorID, &packageID); err != nil {
				t.Fatal(err)
			}
			owner := testutil.NewClient(t, e)
			testutil.Expect(t, owner.Do(http.MethodPost, "/auth/login", map[string]string{"email": "owner@knitlab.co", "password": "tingo-demo-pass"}), http.StatusOK)
			testutil.Expect(t, owner.Do(http.MethodPatch, "/admin/vendors/"+vendorID.String()+"/orders/"+packageID.String(), map[string]string{"status": "out_for_delivery"}), http.StatusOK)
			m.sent = nil
			if _, err := notify.NewProcessor(d, m).ProcessBatch(t.Context()); err != nil {
				t.Fatal(err)
			}
			if (len(m.sent) == 1) != tc.customer || len(m.sent) > 1 {
				t.Fatalf("%d emails about the package", len(m.sent))
			}
			for _, msg := range m.sent {
				link := strings.ReplaceAll(tc.orderURL, "{number}", o.Number)
				if !strings.Contains(msg.Text, link) || (link == "" && strings.Contains(msg.HTML, "View your order")) ||
					strings.Contains(msg.Text, shop+"/orders/") != (link != "") || strings.Contains(msg.Text, d.Cfg.StoreURL) {
					t.Errorf("package email link, want %q: %s", link, msg.Text)
				}
			}
		})
	}
}

func TestProductPagesAndImages(t *testing.T) {
	d, e := setup(t)
	c := browser(t, e, website(t, d, nil))
	type page struct {
		Items []struct {
			Slug     string `json:"slug"`
			ImageURL string `json:"image_url"`
		} `json:"items"`
		Total   int `json:"total"`
		PerPage int `json:"per_page"`
	}
	list := func(query string) page {
		t.Helper()
		r := c.Do(http.MethodGet, "/v1/products"+query, nil)
		testutil.Expect(t, r, http.StatusOK)
		return testutil.Decode[page](t, r)
	}
	all := list("")
	if all.Total != len(all.Items) || all.Total < 10 || all.PerPage != 50 {
		t.Fatalf("first page: total %d, %d items, per_page %d", all.Total, len(all.Items), all.PerPage)
	}
	seen := map[string]bool{}
	for p := range 4 {
		for _, it := range list("?per_page=3&page=" + string(rune('1'+p))).Items {
			if seen[it.Slug] {
				t.Errorf("%s is on two pages", it.Slug)
			}
			seen[it.Slug] = true
		}
	}
	if len(seen) != min(all.Total, 12) {
		t.Errorf("4 pages of 3 gave %d products", len(seen))
	}
	testutil.Expect(t, c.Do(http.MethodGet, "/v1/products?page=50000000", nil), http.StatusUnprocessableEntity)
	if newest := list("?sort=-created_at"); newest.Items[0].Slug != all.Items[len(all.Items)-1].Slug {
		t.Errorf("newest first starts with %s", newest.Items[0].Slug)
	}
	if v := list("?vendor=yangla-clothing"); v.Total != 4 || len(v.Items) != 4 {
		t.Errorf("one vendor: total %d, %d items", v.Total, len(v.Items))
	}
	if v := list("?category=hoodies"); v.Total != 1 || len(v.Items) != 1 {
		t.Errorf("one category: total %d, %d items", v.Total, len(v.Items))
	}
	for _, it := range all.Items {
		if !strings.HasPrefix(it.ImageURL, "https://tingo.test/products/") {
			t.Errorf("image %q is not a full address", it.ImageURL)
		}
	}
	// Every *url field in every answer, wherever it is nested.
	token, _ := fill(t, d, c)
	for _, path := range []string{"/v1/products/white-tee", "/v1/vendors", "/v1/categories", "/v1/cart"} {
		r := c.Do(http.MethodGet, path, nil, cart.TokenHeader, token)
		testutil.Expect(t, r, http.StatusOK)
		var v any
		if err := json.Unmarshal(r.Body, &v); err != nil {
			t.Fatal(err)
		}
		eachURL(v, func(key, val string) {
			if strings.HasPrefix(val, "/") {
				t.Errorf("%s: %s is %q", path, key, val)
			}
		})
	}
	// TINGO's own answers keep paths.
	if r := testutil.NewClient(t, e).Do(http.MethodGet, "/store/products", nil); strings.Contains(string(r.Body), "https://tingo.test") {
		t.Error("the store API changed")
	}
}

func eachURL(v any, fn func(key, val string)) {
	switch v := v.(type) {
	case []any:
		for _, x := range v {
			eachURL(x, fn)
		}
	case map[string]any:
		for k, x := range v {
			if s, ok := x.(string); ok && strings.HasSuffix(k, "url") {
				fn(k, s)
			}
			eachURL(x, fn)
		}
	}
}

func TestOrderLimitPerVisitor(t *testing.T) {
	d, e := setup(t)
	if _, err := d.Pool.Exec(t.Context(), `UPDATE product_variants SET stock = 1000`); err != nil {
		t.Fatal(err)
	}
	c := browser(t, e, website(t, d, nil))
	token, view := fill(t, d, c)
	// Tries that fail don't count: a website's server makes them for all its shoppers.
	wrong := view
	wrong.Totals.Total++
	for range 12 {
		testutil.Expect(t, place(c, token, wrong), http.StatusConflict)
	}
	testutil.Expect(t, place(c, token, view), http.StatusCreated)
	testutil.Expect(t, place(c, token, view), http.StatusCreated) // the same order again doesn't count either
	// The limit refills while this runs, one order every 6 seconds: a slow machine gets a few more.
	placed := 1
	for ; placed < 25; placed++ {
		time.Sleep(400 * time.Millisecond) // stay under the request limit
		token, view = fill(t, d, c)
		if r := place(c, token, view); r.Code != http.StatusCreated {
			if testutil.ErrorCode(t, r) != "order_limit" {
				t.Errorf("code: %s", r.Body)
			}
			break
		}
	}
	if placed < 10 || placed == 25 {
		t.Errorf("%d orders before the limit, want 10 and a few at most", placed)
	}
}
