package admin_test

import (
	"context"
	"net/http"
	"slices"
	"strconv"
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

	// Paging: 6 products, 4 per page.
	p1 := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, base+"?per_page=4&sort=price", nil))
	p2 := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, base+"?per_page=4&sort=price&page=2", nil))
	if p1.Total != 6 || len(p1.Items) != 4 || len(p2.Items) != 2 || p1.Sort != "price" || p2.Page != 2 || p1.PerPage != 4 {
		t.Fatalf("pages = %+v / %+v", p1, p2)
	}
	all := append(p1.Items, p2.Items...)
	if !slices.IsSortedFunc(all, func(a, b listProduct) int { return int(a.PriceCents - b.PriceCents) }) {
		t.Fatalf("not sorted by price: %+v", all)
	}
	desc := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, base+"?sort=-stock", nil)).Items
	if !slices.IsSortedFunc(desc, func(a, b listProduct) int { return b.TotalStock - a.TotalStock }) {
		t.Fatalf("not sorted by stock desc: %+v", desc)
	}
	byTitle := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, base+"?sort=title", nil)).Items
	if byTitle[0].Title != "Basecamp Oversized Hoodie" {
		t.Fatalf("by title = %+v", byTitle[0])
	}

	// Filters and search.
	var hoodies uuid.UUID
	if err := d.Pool.QueryRow(context.Background(), "SELECT id FROM categories WHERE slug = 'hoodies'").Scan(&hoodies); err != nil {
		t.Fatal(err)
	}
	if l := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, base+"?category_id="+hoodies.String(), nil)); l.Total != 3 {
		t.Fatalf("hoodies = %+v", l)
	}
	if l := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, base+"?q=TEE", nil)); l.Total != 3 {
		t.Fatalf("q=TEE = %+v", l)
	}
	// LIKE wildcards are literal: "%" matches no title.
	if l := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, base+"?q=%25", nil)); l.Total != 0 {
		t.Fatalf("q=%% = %+v", l)
	}
	if l := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, base+"?status=draft", nil)); l.Total != 0 || l.Items == nil {
		t.Fatalf("drafts = %+v", l)
	}
	// A page past the end is empty, with the real total.
	if l := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, base+"?page=9", nil)); len(l.Items) != 0 || l.Total != 6 {
		t.Fatalf("past the end = %+v", l)
	}

	// Bad parameters name every field.
	r := super.Do(http.MethodGet, base+"?sort=password&status=sold&page=0&category_id=x", nil)
	testutil.Expect(t, r, http.StatusUnprocessableEntity)
	r = super.Do(http.MethodGet, base+"?status=sold&category_id=x", nil)
	testutil.Expect(t, r, http.StatusUnprocessableEntity)

	// Platform list: vendor filter plus total across vendors.
	pl := testutil.Decode[page[listProduct]](t, super.Do(http.MethodGet, "/admin/platform/products?vendor_id="+yangla.String()+"&q=hoodie", nil))
	if pl.Total != 3 {
		t.Fatalf("platform yangla hoodies = %+v", pl)
	}
}

func TestOrderListParams(t *testing.T) {
	d, e := setup(t, false)
	yangla := vendorID(t, d, "yangla-clothing")
	zip, _ := variantStock(t, d, "YG-HD-ZIP-M")
	tee, _ := variantStock(t, d, "YG-TE-LGO-M")
	placeOrder(t, e, zip, 1) // 6900
	placeOrder(t, e, tee, 3) // 7200
	placeOrder(t, e, tee, 1) // 2400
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
	d, e := setup(t, false)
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

	// Audit feed: 3 rows, 2 per page through the cursor.
	for _, name := range []string{"A", "B", "C"} {
		testutil.Expect(t, super.Do(http.MethodPost, "/admin/platform/orgs", map[string]string{"name": "Org " + name}), http.StatusCreated)
	}
	// A new org has no vendor yet: its members screen can't be reached.
	if o := testutil.Decode[page[named]](t, super.Do(http.MethodGet, "/admin/platform/orgs?q=Org+A", nil)); o.Total != 1 || o.Items[0].FirstVendorID != nil {
		t.Fatalf("new org = %+v", o)
	}
	first := testutil.Decode[page[auditRow]](t, super.Do(http.MethodGet, "/admin/platform/audit", nil))
	if len(first.Items) != 3 || first.NextCursor != nil {
		t.Fatalf("audit = %+v", first)
	}
	var newest int64
	if err := d.Pool.QueryRow(context.Background(), "SELECT max(id) FROM admin_audit").Scan(&newest); err != nil {
		t.Fatal(err)
	}
	if a := testutil.Decode[page[auditRow]](t, super.Do(http.MethodGet, "/admin/platform/audit?cursor="+strconv.FormatInt(newest, 10), nil)); len(a.Items) != 2 {
		t.Fatalf("after cursor = %+v", a)
	}
	if a := testutil.Decode[page[auditRow]](t, super.Do(http.MethodGet, "/admin/platform/audit?q=nobody", nil)); len(a.Items) != 0 {
		t.Fatalf("actor filter = %+v", a)
	}
	if a := testutil.Decode[page[auditRow]](t, super.Do(http.MethodGet, "/admin/platform/audit?failed=true", nil)); len(a.Items) != 0 {
		t.Fatalf("failed filter = %+v", a)
	}
	testutil.Expect(t, super.Do(http.MethodGet, "/admin/platform/audit?cursor=x", nil), http.StatusUnprocessableEntity)
}
