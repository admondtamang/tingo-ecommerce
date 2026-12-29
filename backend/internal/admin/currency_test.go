package admin_test

import (
	"context"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/google/uuid"
)

type vendorCurrency struct {
	Currency        string `json:"currency"`
	CodFeeCents     int64  `json:"cod_fee_cents"`
	ShippingCarrier string `json:"shipping_carrier"` // null: ""
	OrgName         string `json:"org_name"`
	HiddenProducts  *int   `json:"hidden_products"`
}

type currencyRow struct {
	Status     string `json:"status"`
	Currency   string `json:"currency"`
	PriceCents int64  `json:"price_cents"`
	TotalCents int64  `json:"total_cents"`
}

func TestVendorCurrency(t *testing.T) {
	d, e := setup(t, false)
	base := vendorPath(vendorID(t, d, "knitlab"))
	owner := signIn(t, e, "owner@knitlab.co")
	hoodie, _ := variantStock(t, d, "TG-HD-420-CBL-M")
	placeOrder(t, e, hoodie, 1)
	addr := map[string]any{"line1": "10 Mill St", "city": "Portland", "state": "Oregon", "postal_code": "97201", "country_code": "US"}
	ship := map[string]any{"cod_fee_cents": 300, "shipping_carrier": "ups", "ship_from": addr}
	testutil.Expect(t, owner.Do(http.MethodPut, base+"/shipping", ship), http.StatusOK)
	put := func(c *testutil.Client, currency string) testutil.Resp {
		return c.Do(http.MethodPut, base+"/currency", map[string]string{"currency": currency})
	}

	// ── Who, and what is refused ──────────────────────────────────
	testutil.Expect(t, put(signIn(t, e, "owner@yangla.store"), "NPR"), http.StatusNotFound)
	r := put(owner, "EUR")
	testutil.Expect(t, r, http.StatusUnprocessableEntity)
	if testutil.Fields(t, r)["currency"] == "" {
		t.Fatalf("unknown currency: %s", r.Body)
	}
	setRole := func(role string) {
		if _, err := d.Pool.Exec(context.Background(), "UPDATE org_memberships SET role = $1 WHERE user_id = (SELECT id FROM users WHERE email = 'owner@knitlab.co')", role); err != nil {
			t.Fatal(err)
		}
	}
	setRole("staff")
	testutil.Expect(t, put(owner, "NPR"), http.StatusForbidden)
	setRole("owner")

	// ── Same currency: nothing changes ────────────────────────────
	r = put(owner, "USD")
	testutil.Expect(t, r, http.StatusOK)
	if v := testutil.Decode[vendorCurrency](t, r); v.Currency != "USD" || v.CodFeeCents != 300 || v.ShippingCarrier != "ups" || v.HiddenProducts == nil || *v.HiddenProducts != 0 {
		t.Fatalf("same currency: %s", r.Body)
	}
	shop := testutil.NewClient(t, e)
	testutil.Expect(t, shop.Do(http.MethodGet, "/store/products/everyday-pullover-hoodie", nil), http.StatusOK)

	// ── Switch: products hidden at their old price, fee 0, UPS off ─
	r = put(owner, "NPR")
	testutil.Expect(t, r, http.StatusOK)
	if v := testutil.Decode[vendorCurrency](t, r); v.Currency != "NPR" || v.CodFeeCents != 0 || v.ShippingCarrier != "" || v.OrgName == "" || v.HiddenProducts == nil || *v.HiddenProducts != 2 {
		t.Fatalf("switched: %s", r.Body)
	}
	testutil.Expect(t, shop.Do(http.MethodGet, "/store/products/everyday-pullover-hoodie", nil), http.StatusNotFound)
	products := testutil.Decode[page[currencyRow]](t, owner.Do(http.MethodGet, base+"/products?sort=price", nil)).Items
	want := []currencyRow{{Status: "draft", Currency: "USD", PriceCents: 6400}, {Status: "draft", Currency: "USD", PriceCents: 7400}}
	if !slices.Equal(products, want) {
		t.Fatalf("hidden products = %+v", products)
	}
	me := testutil.Decode[struct {
		Orgs []struct {
			Vendors []struct{ Name, Currency string } `json:"vendors"`
		} `json:"orgs"`
	}](t, owner.Do(http.MethodGet, "/admin/me", nil))
	if vs := me.Orgs[0].Vendors; len(vs) != 2 || vs[0].Currency != "NPR" || vs[1].Currency != "USD" {
		t.Fatalf("me = %+v", me)
	}

	// ── Shipping: no UPS, and the fee is in rupees ────────────────
	r = owner.Do(http.MethodPut, base+"/shipping", ship)
	testutil.Expect(t, r, http.StatusUnprocessableEntity)
	if testutil.Fields(t, r)["shipping_carrier"] == "" {
		t.Fatalf("UPS for an NPR vendor: %s", r.Body)
	}
	r = owner.Do(http.MethodPut, base+"/shipping", map[string]any{"cod_fee_cents": 100_001, "shipping_carrier": ""})
	if f := testutil.Fields(t, r); r.Code != http.StatusUnprocessableEntity || !strings.Contains(f["cod_fee_cents"], "Rs 1,000") {
		t.Fatalf("fee range: %s", r.Body)
	}
	testutil.Expect(t, owner.Do(http.MethodPut, base+"/shipping", map[string]any{"cod_fee_cents": 15000, "shipping_carrier": ""}), http.StatusOK)
	// A Store page left open since before the switch: its fee was typed in dollars.
	r = owner.Do(http.MethodPut, base+"/shipping", map[string]any{"cod_fee_cents": 300, "shipping_carrier": "", "currency": "USD"})
	if testutil.Expect(t, r, http.StatusConflict); !strings.Contains(string(r.Body), "currency_changed") {
		t.Fatalf("stale fee: %s", r.Body)
	}

	// ── The order placed before stays in dollars ──────────────────
	id := testutil.Decode[orderList](t, owner.Do(http.MethodGet, base+"/orders", nil)).Orders[0].ID.String()
	rows := testutil.Decode[page[currencyRow]](t, owner.Do(http.MethodGet, base+"/orders", nil)).Items
	detail := testutil.Decode[currencyRow](t, owner.Do(http.MethodGet, base+"/orders/"+id, nil))
	if len(rows) != 1 || rows[0].Currency != "USD" || detail.Currency != "USD" || detail.TotalCents != 7400 {
		t.Fatalf("old order: list %+v detail %+v", rows, detail)
	}

	// ── A super admin's switch is audited ─────────────────────────
	super := signIn(t, e, "admin@tingo.store")
	testutil.Expect(t, put(super, "USD"), http.StatusOK)
	if a := testutil.Decode[page[auditRow]](t, super.Do(http.MethodGet, "/admin/platform/audit", nil)).Items; len(a) != 1 || a[0].Route != "/admin/vendors/:vendor/currency" {
		t.Fatalf("audit = %+v", a)
	}
}

// A price typed in the old currency never goes on sale as the same number in the new one.
func TestProductPriceCurrency(t *testing.T) {
	d, e := setup(t, false)
	ctx := context.Background()
	knitlab := vendorID(t, d, "knitlab")
	base := vendorPath(knitlab) + "/products"
	owner := signIn(t, e, "owner@knitlab.co")
	type form struct {
		ID         uuid.UUID `json:"id"`
		Currency   string    `json:"currency"`
		Status     string    `json:"status"`
		PriceCents int64     `json:"price_cents"`
		UpdatedAt  time.Time `json:"updated_at"`
	}
	input := func(price int64, currency string, updated *time.Time) map[string]any {
		m := map[string]any{"title": "Knit Cap", "status": "active", "image_url": "/products/cap_stone.jpg", "price_cents": price,
			"updated_at": updated, "variants": []map[string]any{{"size": "M", "sku": "CAP-M", "stock": 5}}}
		if currency != "" {
			m["currency"] = currency
		}
		return m
	}
	refused := func(what string, r testutil.Resp) {
		t.Helper()
		if r.Code != http.StatusConflict || testutil.ErrorCode(t, r) != "currency_changed" {
			t.Fatalf("%s: %d %s", what, r.Code, r.Body)
		}
	}
	r := owner.Do(http.MethodPost, base, input(3200, "", nil))
	testutil.Expect(t, r, http.StatusCreated)
	p := testutil.Decode[form](t, r)
	path := base + "/" + p.ID.String()
	get := func() form { return testutil.Decode[form](t, owner.Do(http.MethodGet, path, nil)) }

	// ── The switch commits while a save is running ────────────────
	tx, err := d.Pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := d.Q.WithTx(tx)
	if _, err := q.LockVendor(ctx, knitlab); err != nil {
		t.Fatal(err)
	}
	if _, err := q.SwitchVendorCurrency(ctx, db.SwitchVendorCurrencyParams{ID: knitlab, Currency: "NPR"}); err != nil {
		t.Fatal(err)
	}
	saved := make(chan testutil.Resp, 1)
	go func() { saved <- owner.Do(http.MethodPut, path, input(3200, "USD", &p.UpdatedAt)) }()
	for waiting, deadline := false, time.Now().Add(10*time.Second); !waiting; time.Sleep(5 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("the save did not wait for the switch")
		}
		if err := d.Pool.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock')").Scan(&waiting); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := q.HideVendorProducts(ctx, knitlab); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	refused("save during the switch", <-saved)

	// ── After it: only a price stated in the new currency sells ───
	refused("new product priced in USD", owner.Do(http.MethodPost, base, input(3200, "USD", nil)))
	if p = get(); p.Currency != "USD" || p.PriceCents != 3200 || p.Status != "draft" {
		t.Fatalf("hidden = %+v", p)
	}
	refused("old price, no currency", owner.Do(http.MethodPut, path, input(3200, "", &p.UpdatedAt)))
	r = owner.Do(http.MethodPut, path, input(480000, "NPR", &p.UpdatedAt))
	testutil.Expect(t, r, http.StatusOK)
	if p = testutil.Decode[form](t, r); p.Currency != "NPR" || p.PriceCents != 480000 || p.Status != "active" {
		t.Fatalf("repriced = %+v", p)
	}
	type sold struct {
		Currency string `json:"currency"`
		Price    int64  `json:"price"`
	}
	shop := testutil.NewClient(t, e)
	if s := testutil.Decode[sold](t, shop.Do(http.MethodGet, "/store/products/knit-cap", nil)); s != (sold{"NPR", 480000}) {
		t.Fatalf("on the store = %+v", s)
	}

	// ── Back to USD: prices never retyped are right again ─────────
	r = owner.Do(http.MethodPut, vendorPath(knitlab)+"/currency", map[string]string{"currency": "USD"})
	testutil.Expect(t, r, http.StatusOK)
	if p = get(); p.Currency != "NPR" || p.PriceCents != 480000 || p.Status != "draft" {
		t.Fatalf("rupee price after switching back = %+v", p)
	}
	rows := testutil.Decode[page[currencyRow]](t, owner.Do(http.MethodGet, base+"?sort=price", nil)).Items
	if want := []currencyRow{{Status: "draft", Currency: "NPR", PriceCents: 480000}, {Status: "draft", Currency: "USD", PriceCents: 6400},
		{Status: "draft", Currency: "USD", PriceCents: 7400}}; !slices.Equal(rows, want) {
		t.Fatalf("after switching back = %+v", rows)
	}
	refused("rupee price, no currency", owner.Do(http.MethodPut, path, input(480000, "", &p.UpdatedAt)))
	var n int
	if err := d.Pool.QueryRow(ctx, "SELECT count(*) FROM products p JOIN vendors v ON v.id = p.vendor_id WHERE p.status = 'active' AND p.currency <> v.currency").Scan(&n); err != nil || n != 0 {
		t.Fatalf("active products priced in another currency = %d (%v)", n, err)
	}
}

// Sorting by price or total groups by currency first; other sorts don't.
func TestCurrencySort(t *testing.T) {
	d, e := setup(t, false)
	tee, _ := variantStock(t, d, "YG-TE-WHT-M")
	hoodie, _ := variantStock(t, d, "TG-HD-420-CBL-M")
	for _, qty := range []int{2, 1} {
		placeOrder(t, e, tee, qty)
		placeOrder(t, e, hoodie, qty)
	}
	super := signIn(t, e, "admin@tingo.store")
	list := func(path string) ([]currencyRow, string) {
		rows := testutil.Decode[page[currencyRow]](t, super.Do(http.MethodGet, "/admin/platform/"+path, nil)).Items
		var groups []string
		for _, r := range rows {
			groups = append(groups, r.Currency)
		}
		return rows, strings.Join(slices.Compact(groups), " ")
	}
	amount := func(r currencyRow) int64 { return r.PriceCents + r.TotalCents }
	for path, dir := range map[string]int64{"products?sort=price": 1, "products?sort=-price": -1, "orders?sort=total": 1, "orders?sort=-total": -1} {
		rows, groups := list(path)
		if len(rows) < 4 || groups != "NPR USD" || !slices.IsSortedFunc(rows, func(a, b currencyRow) int {
			if a.Currency != b.Currency {
				return strings.Compare(a.Currency, b.Currency)
			}
			return int((amount(a) - amount(b)) * dir)
		}) {
			t.Errorf("%s: %+v", path, rows)
		}
	}
	if _, groups := list("products?sort=title"); groups == "NPR USD" {
		t.Error("sort=title is grouped by currency")
	}
}
