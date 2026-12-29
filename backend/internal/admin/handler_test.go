package admin_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/auth"
	"github.com/admondtamang/simple-ecommerce/backend/internal/server"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/google/uuid"
	"github.com/labstack/echo/v4"
)

type client struct {
	t      *testing.T
	e      *echo.Echo
	cookie *http.Cookie
}

type resp struct {
	Code    int
	Body    []byte
	Headers http.Header
}

func (c *client) do(method, path string, body any, headers ...string) resp {
	c.t.Helper()
	var buf bytes.Buffer
	if body != nil {
		_ = json.NewEncoder(&buf).Encode(body)
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	for i := 0; i+1 < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	if c.cookie != nil {
		req.AddCookie(c.cookie)
	}
	rec := httptest.NewRecorder()
	c.e.ServeHTTP(rec, req)
	for _, ck := range rec.Result().Cookies() {
		if ck.Name == auth.CookieName {
			c.cookie = ck
		}
	}
	return resp{rec.Code, rec.Body.Bytes(), rec.Header()}
}

func decode[T any](t *testing.T, r resp) T {
	t.Helper()
	var v T
	if err := json.Unmarshal(r.Body, &v); err != nil {
		t.Fatalf("decode %s: %v", r.Body, err)
	}
	return v
}

func expect(t *testing.T, r resp, code int) {
	t.Helper()
	if r.Code != code {
		t.Fatalf("status %d, want %d: %s", r.Code, code, r.Body)
	}
}

func setup(t *testing.T, devLogin bool) (app.Deps, *echo.Echo) {
	d := testutil.NewDeps(t)
	d.Cfg.DevLogin = devLogin
	return d, server.New(d)
}

func orgID(t *testing.T, d app.Deps, slug string) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	if err := d.Pool.QueryRow(context.Background(), "SELECT id FROM organizations WHERE slug = $1", slug).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func vendorID(t *testing.T, d app.Deps, slug string) uuid.UUID {
	t.Helper()
	var id uuid.UUID
	if err := d.Pool.QueryRow(context.Background(), "SELECT id FROM vendors WHERE slug = $1", slug).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

// vendorPath is the base of a vendor screen's API.
func vendorPath(id uuid.UUID) string { return "/admin/vendors/" + id.String() }

func variantStock(t *testing.T, d app.Deps, sku string) (uuid.UUID, int) {
	t.Helper()
	var id uuid.UUID
	var n int
	if err := d.Pool.QueryRow(context.Background(),
		"SELECT id, stock FROM product_variants WHERE sku = $1", sku).Scan(&id, &n); err != nil {
		t.Fatal(err)
	}
	return id, n
}

// placeOrder buys qty of sku as a guest through the public API.
func placeOrder(t *testing.T, e *echo.Echo, variant uuid.UUID, qty int) string {
	t.Helper()
	shop := &client{t: t, e: e}
	r := shop.do(http.MethodPost, "/store/cart/items", map[string]any{"variant_id": variant, "quantity": qty})
	expect(t, r, http.StatusOK)
	token := r.Headers.Get("Cart-Token")
	r = shop.do(http.MethodPatch, "/store/cart/customer", map[string]any{
		"email": "ada@example.com", "name": "Ada Lovelace",
		"address": map[string]string{"line1": "12 Analytical St", "city": "Portland", "state": "OR",
			"postal_code": "97201", "country_code": "US"},
	}, "Cart-Token", token)
	expect(t, r, http.StatusOK)
	r = shop.do(http.MethodPut, "/store/cart/shipping", map[string]string{"method": "cod", "area": "inside_valley"}, "Cart-Token", token)
	expect(t, r, http.StatusOK) // the area only counts for vendors that charge by area (Yangla)
	total := decode[struct{ Totals struct{ Total int64 } }](t, r).Totals.Total
	r = shop.do(http.MethodPost, "/store/checkout", map[string]any{"expected_total": total}, "Cart-Token", token)
	expect(t, r, http.StatusCreated)
	return decode[struct{ Number string }](t, r).Number
}

// page is the envelope of every list endpoint (the audit feed uses NextCursor).
type page[T any] struct {
	Items      []T     `json:"items"`
	Total      int     `json:"total"`
	Page       int     `json:"page"`
	PerPage    int     `json:"per_page"`
	Sort       string  `json:"sort"`
	NextCursor *string `json:"next_cursor"`
}

type orderList struct {
	Total  int    `json:"total"`
	Sort   string `json:"sort"`
	Orders []struct {
		ID         uuid.UUID `json:"id"`
		Number     string    `json:"number"`
		Status     string    `json:"status"`
		VendorName string    `json:"vendor_name"`
		ItemCount  int       `json:"item_count"`
	} `json:"items"`
	Counts map[string]int `json:"counts"`
}

type orderDetail struct {
	Status       string   `json:"status"`
	NextStatuses []string `json:"next_statuses"`
	TotalCents   int64    `json:"total_cents"`
	Items        []struct {
		SKU      string `json:"sku"`
		Quantity int    `json:"quantity"`
	} `json:"items"`
}

func TestDevLoginDisabled(t *testing.T) {
	_, e := setup(t, false)
	c := &client{t: t, e: e}
	expect(t, c.do(http.MethodGet, "/admin/dev-login", nil), http.StatusNotFound)
	expect(t, c.do(http.MethodPost, "/admin/dev-login", map[string]string{"email": "admin@tingo.store"}), http.StatusNotFound)
}

func TestSignInAndScoping(t *testing.T) {
	d, e := setup(t, true)
	northwind := orgID(t, d, "northwind")
	knitlab, northline, baseLoom := vendorID(t, d, "knitlab"), vendorID(t, d, "northline"), vendorID(t, d, "base-loom")

	anon := &client{t: t, e: e}
	expect(t, anon.do(http.MethodGet, "/admin/me", nil), http.StatusUnauthorized)
	users := decode[[]struct{ Email string }](t, anon.do(http.MethodGet, "/admin/dev-login", nil))
	if len(users) != 3 || users[0].Email != "admin@tingo.store" {
		t.Fatalf("dev users = %+v", users)
	}
	expect(t, anon.do(http.MethodPost, "/admin/dev-login", map[string]string{"email": "nobody@example.com"}), http.StatusUnprocessableEntity)

	// A forged cookie is rejected.
	forged := &client{t: t, e: e, cookie: &http.Cookie{Name: auth.CookieName, Value: "AAAA.BBBB"}}
	expect(t, forged.do(http.MethodGet, "/admin/me", nil), http.StatusUnauthorized)

	type me struct {
		IsSuperAdmin bool `json:"is_super_admin"`
		Orgs         []struct {
			ID      uuid.UUID `json:"id"`
			Role    string    `json:"role"`
			Vendors []struct {
				ID   uuid.UUID `json:"id"`
				Slug string    `json:"slug"`
			} `json:"vendors"`
		} `json:"orgs"`
	}

	owner := &client{t: t, e: e}
	expect(t, owner.do(http.MethodPost, "/admin/dev-login", map[string]string{"email": "owner@knitlab.co"}), http.StatusOK)
	m := decode[me](t, owner.do(http.MethodGet, "/admin/me", nil))
	// The switcher lists both vendors of the owner's one organization.
	if m.IsSuperAdmin || len(m.Orgs) != 1 || m.Orgs[0].ID != northwind || m.Orgs[0].Role != "owner" ||
		len(m.Orgs[0].Vendors) != 2 || m.Orgs[0].Vendors[0].Slug != "knitlab" || m.Orgs[0].Vendors[1].Slug != "northline" {
		t.Fatalf("owner me = %+v", m)
	}
	v := decode[struct {
		Slug    string `json:"slug"`
		OrgName string `json:"org_name"`
		Role    string `json:"role"`
	}](t, owner.do(http.MethodGet, vendorPath(knitlab), nil))
	if v.Slug != "knitlab" || v.OrgName != "Northwind Collective" || v.Role != "owner" {
		t.Fatalf("vendor = %+v", v)
	}
	expect(t, owner.do(http.MethodGet, vendorPath(northline)+"/products", nil), http.StatusOK)
	// Another org's vendor is invisible, not forbidden.
	expect(t, owner.do(http.MethodGet, vendorPath(baseLoom), nil), http.StatusNotFound)
	expect(t, owner.do(http.MethodGet, vendorPath(baseLoom)+"/products", nil), http.StatusNotFound)
	expect(t, owner.do(http.MethodGet, "/admin/vendors/not-a-uuid/orders", nil), http.StatusNotFound)
	expect(t, owner.do(http.MethodGet, vendorPath(uuid.New())+"/orders", nil), http.StatusNotFound)

	// Each vendor screen lists only that vendor's products.
	for _, id := range []uuid.UUID{knitlab, northline} {
		products := decode[page[struct {
			VendorID uuid.UUID `json:"vendor_id"`
		}]](t, owner.do(http.MethodGet, vendorPath(id)+"/products", nil)).Items
		if len(products) == 0 {
			t.Fatalf("vendor %s has no products", id)
		}
		for _, p := range products {
			if p.VendorID != id {
				t.Fatalf("vendor %s lists another vendor's product: %+v", id, p)
			}
		}
	}

	super := &client{t: t, e: e}
	expect(t, super.do(http.MethodPost, "/admin/dev-login", map[string]string{"email": "admin@tingo.store"}), http.StatusOK)
	// No switcher for the super admin, but every vendor's screens open directly.
	if m := decode[me](t, super.do(http.MethodGet, "/admin/me", nil)); !m.IsSuperAdmin || len(m.Orgs) != 0 {
		t.Fatalf("super me = %+v", m)
	}
	expect(t, super.do(http.MethodGet, vendorPath(baseLoom)+"/products", nil), http.StatusOK)

	expect(t, owner.do(http.MethodPost, "/auth/logout", nil), http.StatusNoContent)
	expect(t, owner.do(http.MethodGet, "/admin/me", nil), http.StatusUnauthorized)
}

func TestOrderLifecycleAndRestock(t *testing.T) {
	d, e := setup(t, true)
	knitlab, northline, baseLoom := vendorID(t, d, "knitlab"), vendorID(t, d, "northline"), vendorID(t, d, "base-loom")
	crewM, before := variantStock(t, d, "TG-CR-FT-OAT-M") // KnitLab (Northwind), stock 1
	number := placeOrder(t, e, crewM, 1)
	if _, n := variantStock(t, d, "TG-CR-FT-OAT-M"); n != before-1 {
		t.Fatalf("stock after order = %d, want %d", n, before-1)
	}

	owner := &client{t: t, e: e}
	expect(t, owner.do(http.MethodPost, "/admin/dev-login", map[string]string{"email": "owner@knitlab.co"}), http.StatusOK)
	base := vendorPath(knitlab) + "/orders"

	list := decode[orderList](t, owner.do(http.MethodGet, base, nil))
	if len(list.Orders) != 1 || list.Orders[0].Number != number || list.Orders[0].ItemCount != 1 ||
		list.Counts["all"] != 1 || list.Counts["pending"] != 1 {
		t.Fatalf("list = %+v", list)
	}
	id := list.Orders[0].ID.String()
	if l := decode[orderList](t, owner.do(http.MethodGet, base+"?status=collected", nil)); len(l.Orders) != 0 {
		t.Fatalf("collected filter = %+v", l.Orders)
	}
	if l := decode[orderList](t, owner.do(http.MethodGet, base+"?q="+number, nil)); len(l.Orders) != 1 {
		t.Fatalf("search = %+v", l.Orders)
	}
	expect(t, owner.do(http.MethodGet, base+"?status=lost", nil), http.StatusUnprocessableEntity)

	det := decode[orderDetail](t, owner.do(http.MethodGet, base+"/"+id, nil))
	if det.Status != "pending" || len(det.Items) != 1 || det.Items[0].SKU != "TG-CR-FT-OAT-M" ||
		len(det.NextStatuses) != 2 || det.TotalCents != 6400 {
		t.Fatalf("detail = %+v", det)
	}

	// The order lives under its own vendor only: not under the org's other
	// vendor, and not under another org's vendor even for the super admin.
	expect(t, owner.do(http.MethodGet, vendorPath(northline)+"/orders/"+id, nil), http.StatusNotFound)
	expect(t, owner.do(http.MethodPatch, vendorPath(northline)+"/orders/"+id, map[string]string{"status": "cancelled"}), http.StatusNotFound)
	if l := decode[orderList](t, owner.do(http.MethodGet, vendorPath(northline)+"/orders", nil)); len(l.Orders) != 0 || l.Counts["all"] != 0 {
		t.Fatalf("other vendor's list = %+v", l)
	}
	super := &client{t: t, e: e}
	expect(t, super.do(http.MethodPost, "/admin/dev-login", map[string]string{"email": "admin@tingo.store"}), http.StatusOK)
	expect(t, super.do(http.MethodGet, vendorPath(baseLoom)+"/orders/"+id, nil), http.StatusNotFound)

	// pending → collected skips a step.
	expect(t, owner.do(http.MethodPatch, base+"/"+id, map[string]string{"status": "collected"}), http.StatusConflict)

	r := owner.do(http.MethodPatch, base+"/"+id, map[string]string{"status": "out_for_delivery"})
	expect(t, r, http.StatusOK)
	if det := decode[orderDetail](t, r); det.Status != "out_for_delivery" || det.NextStatuses[0] != "collected" {
		t.Fatalf("after dispatch = %+v", det)
	}

	r = owner.do(http.MethodPatch, base+"/"+id, map[string]string{"status": "cancelled"})
	expect(t, r, http.StatusOK)
	if det := decode[orderDetail](t, r); det.Status != "cancelled" || len(det.NextStatuses) != 0 {
		t.Fatalf("after cancel = %+v", det)
	}
	if _, n := variantStock(t, d, "TG-CR-FT-OAT-M"); n != before {
		t.Fatalf("stock after cancel = %d, want %d (restocked)", n, before)
	}

	// Cancelled is final: a second cancel must not restock again.
	expect(t, owner.do(http.MethodPatch, base+"/"+id, map[string]string{"status": "cancelled"}), http.StatusConflict)
	if _, n := variantStock(t, d, "TG-CR-FT-OAT-M"); n != before {
		t.Fatalf("stock after second cancel = %d, want %d", n, before)
	}
}

func TestConcurrentCancelRestocksOnce(t *testing.T) {
	d, e := setup(t, true)
	knitlab := vendorID(t, d, "knitlab")
	hoodie, before := variantStock(t, d, "TG-HD-420-CBL-M")
	placeOrder(t, e, hoodie, 2)

	owner := &client{t: t, e: e}
	expect(t, owner.do(http.MethodPost, "/admin/dev-login", map[string]string{"email": "owner@knitlab.co"}), http.StatusOK)
	base := vendorPath(knitlab) + "/orders"
	id := decode[orderList](t, owner.do(http.MethodGet, base, nil)).Orders[0].ID.String()

	const n = 10
	codes := make(chan int, n)
	for range n {
		go func() {
			c := &client{t: t, e: e, cookie: owner.cookie}
			codes <- c.do(http.MethodPatch, base+"/"+id, map[string]string{"status": "cancelled"}).Code
		}()
	}
	ok := 0
	for range n {
		if <-codes == http.StatusOK {
			ok++
		}
	}
	if ok != 1 {
		t.Fatalf("%d cancels succeeded, want 1", ok)
	}
	if _, got := variantStock(t, d, "TG-HD-420-CBL-M"); got != before {
		t.Fatalf("stock = %d, want %d", got, before)
	}
	if n := column(t, d, `SELECT count(*)::text FROM order_events`); n != "1" {
		t.Fatalf("%s events, want 1", n)
	}
	if n := column(t, d, `SELECT count(*)::text FROM outbox WHERE topic = 'email.package_status'`); n != "1" {
		t.Fatalf("%s emails to the shopper, want 1", n)
	}
}
