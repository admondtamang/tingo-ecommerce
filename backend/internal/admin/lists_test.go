package admin_test

import (
	"context"
	"net/http"
	"slices"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/google/uuid"
)

type listProduct struct {
	Title      string    `json:"title"`
	PriceCents int64     `json:"price_cents"`
	TotalStock int       `json:"total_stock"`
	VendorID   uuid.UUID `json:"vendor_id"`
}

func TestProductListParams(t *testing.T) {
	d, e := setup(t, false)
	yangla := vendorID(t, d, "yangla-clothing")
	super := signIn(t, e, "admin@tingo.store")
	base := vendorPath(yangla) + "/products"

	// Paging: 4 products, 3 per page.
	p1 := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, base+"?per_page=3&sort=price", nil))
	p2 := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, base+"?per_page=3&sort=price&page=2", nil))
	if p1.Total != 4 || len(p1.Items) != 3 || len(p2.Items) != 1 || p1.Sort != "price" || p2.Page != 2 || p1.PerPage != 3 {
		t.Fatalf("pages = %+v / %+v", p1, p2)
	}
	// Yangla's prices are all equal, so check the order on Northline (6800 and 8800).
	northline := vendorPath(vendorID(t, d, "northline")) + "/products"
	for sort, want := range map[string][]int64{"price": {6800, 8800}, "-price": {8800, 6800}} {
		got := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, northline+"?sort="+sort, nil)).Items
		if len(got) != 2 || got[0].PriceCents != want[0] || got[1].PriceCents != want[1] {
			t.Fatalf("sort=%s: %+v", sort, got)
		}
	}
	desc := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, base+"?sort=-stock", nil)).Items
	if !slices.IsSortedFunc(desc, func(a, b listProduct) int { return b.TotalStock - a.TotalStock }) {
		t.Fatalf("not sorted by stock desc: %+v", desc)
	}
	byTitle := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, base+"?sort=title", nil)).Items
	if byTitle[0].Title != "Black Tee" {
		t.Fatalf("by title = %+v", byTitle[0])
	}

	// Filters and search.
	for slug, want := range map[string]int{"tops": 4, "hoodies": 0} {
		var id uuid.UUID
		if err := d.Pool.QueryRow(context.Background(), "SELECT id FROM categories WHERE slug = $1", slug).Scan(&id); err != nil {
			t.Fatal(err)
		}
		if l := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, base+"?category_id="+id.String(), nil)); l.Total != want {
			t.Fatalf("%s = %+v", slug, l)
		}
	}
	if l := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, base+"?q=OPHANIM", nil)); l.Total != 2 {
		t.Fatalf("q=OPHANIM = %+v", l)
	}
	// LIKE wildcards are literal: "%" matches no title.
	if l := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, base+"?q=%25", nil)); l.Total != 0 {
		t.Fatalf("q=%% = %+v", l)
	}
	if l := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, base+"?status=draft", nil)); l.Total != 0 || l.Items == nil {
		t.Fatalf("drafts = %+v", l)
	}
	// A page past the end is empty, with the real total.
	if l := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, base+"?page=9", nil)); len(l.Items) != 0 || l.Total != 4 {
		t.Fatalf("past the end = %+v", l)
	}

	// Bad parameters name every field.
	r := super.Do(http.MethodGet, base+"?sort=password&status=sold&page=0&category_id=x", nil)
	testutil.Expect(t, r, http.StatusUnprocessableEntity)
	r = super.Do(http.MethodGet, base+"?status=sold&category_id=x", nil)
	testutil.Expect(t, r, http.StatusUnprocessableEntity)

	// Platform list: the vendor filter leaves out Base Loom's tee.
	pl := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, "/admin/platform/products?vendor_id="+yangla.String()+"&q=tee", nil))
	if pl.Total != 4 {
		t.Fatalf("platform yangla tees = %+v", pl)
	}
}

func TestOrderListParams(t *testing.T) {
	d, e := setup(t, false)
	yangla := vendorID(t, d, "yangla-clothing")
	ophanim, _ := variantStock(t, d, "YG-TE-OPB-M")
	white, _ := variantStock(t, d, "YG-TE-WHT-M")
	placeOrder(t, e, ophanim, 2) // 240000
	placeOrder(t, e, white, 3)   // 360000
	placeOrder(t, e, white, 1)   // 120000
	super := signIn(t, e, "admin@tingo.store")
	base := vendorPath(yangla) + "/orders"

	l := testutil.Decode[orderList](t, super.Do(http.MethodGet, base+"?sort=-total&per_page=2", nil))
	if l.Total != 3 || len(l.Orders) != 2 || l.Sort != "-total" || l.Counts["all"] != 3 {
		t.Fatalf("orders = %+v", l)
	}
	two := testutil.Decode[orderList](t, super.Do(http.MethodGet, base+"?sort=-total&per_page=2&page=2", nil))
	if len(two.Orders) != 1 {
		t.Fatalf("page 2 = %+v", two)
	}

	// Counts follow the search and dates but not the status filter.
	var number string
	_ = d.Pool.QueryRow(context.Background(), "SELECT number FROM orders ORDER BY created_at LIMIT 1").Scan(&number)
	s := testutil.Decode[orderList](t, super.Do(http.MethodGet, base+"?q="+number+"&status=collected", nil))
	if s.Total != 0 || s.Counts["all"] != 1 || s.Counts["pending"] != 1 {
		t.Fatalf("search + status = %+v", s)
	}
	if f := testutil.Decode[orderList](t, super.Do(http.MethodGet, base+"?from=2000-01-01&to=2000-01-31", nil)); f.Total != 0 || f.Counts["all"] != 0 {
		t.Fatalf("old dates = %+v", f)
	}
	testutil.Expect(t, super.Do(http.MethodGet, base+"?from=yesterday", nil), http.StatusUnprocessableEntity)
	testutil.Expect(t, super.Do(http.MethodGet, base+"?sort=email", nil), http.StatusUnprocessableEntity)
	if p := testutil.Decode[orderList](t, super.Do(http.MethodGet, "/admin/platform/orders?sort=customer", nil)); p.Total != 3 {
		t.Fatalf("platform = %+v", p)
	}
}

func TestPlatformListParams(t *testing.T) {
	_, e := setup(t, false)
	super := signIn(t, e, "admin@tingo.store")

	type named struct {
		Name          string  `json:"name"`
		Code          string  `json:"code"`
		FirstVendorID *string `json:"first_vendor_id"`
	}
	if v := testutil.Decode[page[named]](t, super.Do(http.MethodGet, "/admin/platform/vendors?sort=-name&per_page=1", nil)); v.Total != 4 || v.Items[0].Name != "Yangla Clothing" {
		t.Fatalf("vendors = %+v", v)
	}
	if v := testutil.Decode[page[named]](t, super.Do(http.MethodGet, "/admin/platform/vendors?q=loom", nil)); v.Total != 1 {
		t.Fatalf("vendors q = %+v", v)
	}
	if o := testutil.Decode[page[named]](t, super.Do(http.MethodGet, "/admin/platform/orgs?q=yang", nil)); o.Total != 1 || o.Items[0].Name != "Yangla" || o.Items[0].FirstVendorID == nil {
		t.Fatalf("orgs = %+v", o)
	}
	if c := testutil.Decode[page[named]](t, super.Do(http.MethodGet, "/admin/platform/coupons?q=win&active=true", nil)); c.Total != 1 || c.Items[0].Code != "WINTER20" {
		t.Fatalf("coupons = %+v", c)
	}
	testutil.Expect(t, super.Do(http.MethodGet, "/admin/platform/coupons?active=maybe", nil), http.StatusUnprocessableEntity)
	if u := testutil.Decode[userList](t, super.Do(http.MethodGet, "/admin/platform/users?kind=super_admin", nil)); u.Total != 1 {
		t.Fatalf("super admins = %+v", u)
	}

	// Audit log: 3 rows, 2 per page.
	for _, name := range []string{"A", "B", "C"} {
		testutil.Expect(t, super.Do(http.MethodPost, "/admin/platform/orgs", map[string]string{"name": "Org " + name}), http.StatusCreated)
	}
	// A new org has no vendor yet: its members screen can't be reached.
	if o := testutil.Decode[page[named]](t, super.Do(http.MethodGet, "/admin/platform/orgs?q=Org+A", nil)); o.Total != 1 || o.Items[0].FirstVendorID != nil {
		t.Fatalf("new org = %+v", o)
	}
	first := testutil.Decode[page[auditRow]](t, super.Do(http.MethodGet, "/admin/platform/audit?per_page=2", nil))
	last := testutil.Decode[page[auditRow]](t, super.Do(http.MethodGet, "/admin/platform/audit?per_page=2&page=2", nil))
	if len(first.Items) != 2 || len(last.Items) != 1 || first.Total != 3 || last.Total != 3 || last.Page != 2 || last.PerPage != 2 {
		t.Fatalf("audit pages = %+v, %+v", first, last)
	}
	if a, b, c := first.Items[0].ID, first.Items[1].ID, last.Items[0].ID; a <= b || b <= c {
		t.Fatalf("not newest first, each once: %d, %d, %d", a, b, c)
	}
	if a := testutil.Decode[page[auditRow]](t, super.Do(http.MethodGet, "/admin/platform/audit?page=9", nil)); a.Items == nil || len(a.Items) != 0 || a.Total != 3 {
		t.Fatalf("past the end = %+v", a)
	}
	if a := testutil.Decode[page[auditRow]](t, super.Do(http.MethodGet, "/admin/platform/audit?q=nobody", nil)); len(a.Items) != 0 || a.Total != 0 {
		t.Fatalf("actor filter = %+v", a)
	}
	if a := testutil.Decode[page[auditRow]](t, super.Do(http.MethodGet, "/admin/platform/audit?failed=true", nil)); len(a.Items) != 0 || a.Total != 0 {
		t.Fatalf("failed filter = %+v", a)
	}
	if a := testutil.Decode[page[auditRow]](t, super.Do(http.MethodGet, "/admin/platform/audit?failed=false&action=request&q=admin", nil)); len(a.Items) != 3 || a.Total != 3 {
		t.Fatalf("all filters = %+v", a)
	}
	testutil.Expect(t, super.Do(http.MethodGet, "/admin/platform/audit?page=x", nil), http.StatusUnprocessableEntity)
}
