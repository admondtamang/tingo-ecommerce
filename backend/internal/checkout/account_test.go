package checkout_test

import (
	"context"
	"fmt"
	"net/http"
	"slices"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/checkout"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/admondtamang/simple-ecommerce/backend/internal/server"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/google/uuid"
)

type accountCart struct {
	Version int `json:"version"`
	Items   []struct {
		SKU      string `json:"sku"`
		Quantity int    `json:"quantity"`
	} `json:"items"`
	Coupon *struct {
		Code string `json:"code"`
	} `json:"coupon"`
	Customer struct {
		Email string `json:"email"`
		Name  string `json:"name"`
	} `json:"customer"`
}

// A guest cart is merged into the account cart at sign-in; signed-in orders
// show up in the account and open without the access key.
func TestAccountCartAndOrders(t *testing.T) {
	d := testutil.NewDeps(t)
	e := server.New(d)
	ctx := context.Background()
	var crew, hoodie uuid.UUID
	if err := d.Pool.QueryRow(ctx, "SELECT id FROM product_variants WHERE sku = 'TG-CR-FT-OAT-L'").Scan(&crew); err != nil {
		t.Fatal(err)
	}
	if err := d.Pool.QueryRow(ctx, "SELECT id FROM product_variants WHERE sku = 'TG-HD-420-CBL-M'").Scan(&hoodie); err != nil {
		t.Fatal(err)
	}

	// Signed in on another device: the account cart already holds a hoodie.
	other := testutil.NewClient(t, e)
	testutil.Expect(t, other.Do(http.MethodPost, "/auth/login", map[string]string{"email": "shopper@tingo.store", "password": "tingo-demo-pass"}), http.StatusOK)
	r := other.Do(http.MethodPost, "/store/cart/items", map[string]any{"variant_id": hoodie, "quantity": 1})
	testutil.Expect(t, r, http.StatusOK)
	if r.Headers.Get("Cart-Token") != "" {
		t.Fatal("account cart answered with a guest Cart-Token")
	}
	if c := testutil.Decode[accountCart](t, r); c.Customer.Email != "shopper@tingo.store" || c.Customer.Name != "Sam Shopper" {
		t.Fatalf("account cart customer not prefilled: %+v", c.Customer)
	}

	// As a guest on this device: crewneck + hoodie + coupon.
	shop := testutil.NewClient(t, e)
	r = shop.Do(http.MethodPost, "/store/cart/items", map[string]any{"variant_id": crew, "quantity": 1})
	testutil.Expect(t, r, http.StatusOK)
	shop.Headers["Cart-Token"] = r.Headers.Get("Cart-Token")
	testutil.Expect(t, shop.Do(http.MethodPost, "/store/cart/items", map[string]any{"variant_id": hoodie, "quantity": 2}), http.StatusOK)
	testutil.Expect(t, shop.Do(http.MethodPost, "/store/cart/coupon", map[string]string{"code": "WELCOME10"}), http.StatusOK)

	testutil.Expect(t, shop.Do(http.MethodPost, "/auth/login", map[string]string{"email": "shopper@tingo.store", "password": "tingo-demo-pass"}), http.StatusOK)
	var guests int
	if err := d.Pool.QueryRow(ctx, "SELECT count(*) FROM carts WHERE user_id IS NULL").Scan(&guests); err != nil {
		t.Fatal(err)
	}
	if guests != 0 {
		t.Fatalf("guest carts left after merge = %d", guests)
	}
	c := testutil.Decode[accountCart](t, shop.Do(http.MethodGet, "/store/cart", nil))
	qty := map[string]int{}
	for _, it := range c.Items {
		qty[it.SKU] = it.Quantity
	}
	if len(c.Items) != 2 || qty["TG-CR-FT-OAT-L"] != 1 {
		t.Fatalf("merged cart = %+v", c.Items)
	}
	for sku, n := range qty {
		if sku != "TG-CR-FT-OAT-L" && n != 3 {
			t.Fatalf("hoodie quantity = %d, want 1+2", n)
		}
	}
	if c.Coupon == nil || c.Coupon.Code != "WELCOME10" {
		t.Fatalf("coupon not carried over: %+v", c.Coupon)
	}
	// The other device sees the same account cart.
	if oc := testutil.Decode[accountCart](t, other.Do(http.MethodGet, "/store/cart", nil)); len(oc.Items) != 2 {
		t.Fatalf("other device cart = %+v", oc.Items)
	}

	r = shop.Do(http.MethodPatch, "/store/cart/customer", map[string]any{
		"email": "shopper@tingo.store", "name": "Sam Shopper", "save_address": true,
		"address": map[string]string{"line1": "1 Main St", "city": "Austin", "state": "TX", "postal_code": "73301", "country_code": "US"},
	})
	testutil.Expect(t, r, http.StatusOK)
	total := testutil.Decode[struct{ Totals struct{ Total int64 } }](t, r).Totals.Total
	r = shop.Do(http.MethodPost, "/store/checkout", map[string]any{"expected_total": total + 1})
	testutil.Expect(t, r, http.StatusConflict) // total_changed: the customer saw a different total
	r = shop.Do(http.MethodPost, "/store/checkout", map[string]any{"expected_total": total})
	testutil.Expect(t, r, http.StatusCreated)
	// save_address: the shipping address is now in the address book, once.
	book := testutil.Decode[struct{ Items []struct{ Line1 string } }](t, shop.Do(http.MethodGet, "/store/account/addresses", nil))
	if len(book.Items) != 1 || book.Items[0].Line1 != "1 Main St" {
		t.Fatalf("address book = %+v", book)
	}
	number := testutil.Decode[struct{ Number string }](t, r).Number

	var owned bool
	if err := d.Pool.QueryRow(ctx, "SELECT user_id IS NOT NULL FROM orders WHERE number = $1", number).Scan(&owned); err != nil || !owned {
		t.Fatalf("order not linked to the account (%v)", err)
	}
	list := testutil.Decode[httpx.ListResponse[checkout.AccountOrder]](t, shop.Do(http.MethodGet, "/store/account/orders", nil)).Items
	if len(list) != 1 || list[0].Number != number || list[0].ItemCount != 4 || len(list[0].Statuses) == 0 {
		t.Fatalf("account orders = %+v", list)
	}
	// The owner opens it without the access key; anyone else does not.
	testutil.Expect(t, shop.Do(http.MethodGet, "/store/orders/"+number, nil), http.StatusOK)
	testutil.Expect(t, testutil.NewClient(t, e).Do(http.MethodGet, "/store/orders/"+number, nil), http.StatusNotFound)
	stranger := testutil.NewClient(t, e)
	testutil.Expect(t, stranger.Do(http.MethodPost, "/auth/register", map[string]string{"email": "eve@example.com", "password": "eavesdropper-1", "name": "Eve"}), http.StatusCreated)
	testutil.Expect(t, stranger.Do(http.MethodGet, "/store/orders/"+number, nil), http.StatusNotFound)
	if l := testutil.Decode[httpx.ListResponse[checkout.AccountOrder]](t, stranger.Do(http.MethodGet, "/store/account/orders", nil)); l.Items == nil || len(l.Items) != 0 || l.Total != 0 {
		t.Fatalf("stranger sees orders: %+v", l)
	}
	testutil.Expect(t, testutil.NewClient(t, e).Do(http.MethodGet, "/store/account/orders", nil), http.StatusUnauthorized)
}

// Every order can be reached, however many there are, and nobody else's.
func TestAccountOrderPages(t *testing.T) {
	d := testutil.NewDeps(t)
	e := server.New(d)
	add := func(email, prefix string, n int) { // three at the same moment, so only the id keeps the pages apart
		t.Helper()
		if _, err := d.Pool.Exec(t.Context(), `INSERT INTO orders (number, access_key_hash, user_id, customer_name, phone, shipping_address, billing_address, subtotal_cents, discount_cents, shipping_cents, total_cents, shipping_method, currency, created_at)
			SELECT $2::text || n, decode(md5($2::text || n), 'hex'), u.id, 'x', 'x', '{}', '{}', 0, 0, 0, 0, 'cod', 'USD', timestamptz '2026-01-01' + n / 3 * interval '1 hour'
			FROM generate_series(1, $3::int) n, users u WHERE u.email = $1`, email, prefix, n); err != nil {
			t.Fatal(err)
		}
	}
	add("shopper@tingo.store", "TG-S", 55)
	add("owner@knitlab.co", "TG-O", 5)

	shop := testutil.NewClient(t, e)
	testutil.Expect(t, shop.Do(http.MethodPost, "/auth/login", map[string]string{"email": "shopper@tingo.store", "password": "tingo-demo-pass"}), http.StatusOK)
	page := func(query string) httpx.ListResponse[checkout.AccountOrder] {
		t.Helper()
		r := shop.Do(http.MethodGet, "/store/account/orders"+query, nil)
		testutil.Expect(t, r, http.StatusOK)
		return testutil.Decode[httpx.ListResponse[checkout.AccountOrder]](t, r)
	}
	var got, want []string
	for p, n := range []int{24, 24, 7, 0} {
		l := page(fmt.Sprintf("?per_page=24&page=%d", p+1))
		if l.Items == nil || len(l.Items) != n || l.Total != 55 || l.Sort != "-created_at" {
			t.Fatalf("page %d: %d items of %d, want %d; sort %s", p+1, len(l.Items), l.Total, n, l.Sort)
		}
		for _, o := range l.Items {
			got = append(got, o.Number)
		}
	}
	if err := d.Pool.QueryRow(t.Context(), `SELECT array_agg(number ORDER BY created_at DESC, id DESC) FROM orders WHERE number LIKE 'TG-S%'`).Scan(&want); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(got, want) {
		t.Errorf("pages gave %v, want %v", got, want)
	}
	if l := page("?sort=created_at"); l.PerPage != 24 || l.Items[0].Number != "TG-S1" && l.Items[0].Number != "TG-S2" {
		t.Errorf("oldest first starts with %+v, %d per page", l.Items[0], l.PerPage)
	}

	r := shop.Do(http.MethodGet, "/store/account/orders?page=x&sort=total", nil)
	testutil.Expect(t, r, http.StatusUnprocessableEntity)
	if f := testutil.Fields(t, r); f["page"] == "" || f["sort"] == "" {
		t.Errorf("fields: %v", f)
	}
	testutil.Expect(t, testutil.NewClient(t, e).Do(http.MethodGet, "/store/account/orders?page=2", nil), http.StatusUnauthorized)
}
