package catalog_test

import (
	"fmt"
	"net/http"
	"slices"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/apiclient"
	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/catalog"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/admondtamang/simple-ecommerce/backend/internal/server"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/labstack/echo/v4"
)

func exec(t *testing.T, d app.Deps, sql string, args ...any) {
	t.Helper()
	if _, err := d.Pool.Exec(t.Context(), sql, args...); err != nil {
		t.Fatal(err)
	}
}

// walk loads every page of a list, and the empty one after the last.
func walk[T any](t *testing.T, e *echo.Echo, path string, perPage, total int) []T {
	t.Helper()
	var all []T
	for page := 1; ; page++ {
		var l httpx.ListResponse[T]
		get(t, e, fmt.Sprintf("%s&per_page=%d&page=%d", path, perPage, page), http.StatusOK, &l)
		if l.Items == nil || l.Total != int64(total) || l.Page != page || l.PerPage != perPage {
			t.Fatalf("%s page %d: total %d, want %d; page %d, per_page %d, items null: %v", path, page, l.Total, total, l.Page, l.PerPage, l.Items == nil)
		}
		if want := max(0, min(perPage, total-(page-1)*perPage)); len(l.Items) != want {
			t.Fatalf("%s page %d of %d: %d items, want %d", path, page, perPage, len(l.Items), want)
		}
		if len(l.Items) == 0 {
			return all
		}
		all = append(all, l.Items...)
	}
}

// Equal prices, times and titles: only the id keeps the pages apart.
func TestProductPages(t *testing.T) {
	d := testutil.NewDeps(t)
	e := server.New(d)
	exec(t, d, `UPDATE products SET status = 'draft'`)
	exec(t, d, `INSERT INTO products (vendor_id, title, slug, status, currency, price_cents, created_at)
		SELECT v.id, 'Tee', 'tee-' || n, 'active', v.currency, n % 5 * 1000, timestamptz '2026-01-01' + n % 3 * interval '1 day'
		FROM generate_series(1, 60) n JOIN vendors v ON v.slug = CASE WHEN n % 2 = 0 THEN 'knitlab' ELSE 'yangla-clothing' END`)
	day := map[string]int{}
	for n := 1; n <= 60; n++ {
		day[fmt.Sprintf("tee-%d", n)] = n % 3
	}
	amount := func(a, b catalog.ProductSummary) int { return int(a.Price - b.Price) }
	dollarsFirst := func(a, b catalog.ProductSummary, then int) int {
		if a.Currency == b.Currency {
			return then
		}
		if a.Currency == "USD" {
			return -1
		}
		return 1
	}

	for sort, cmp := range map[string]func(a, b catalog.ProductSummary) int{
		"created_at":  func(a, b catalog.ProductSummary) int { return day[a.Slug] - day[b.Slug] },
		"-created_at": func(a, b catalog.ProductSummary) int { return day[b.Slug] - day[a.Slug] },
		"price":       func(a, b catalog.ProductSummary) int { return dollarsFirst(a, b, amount(a, b)) },
		"-price":      func(a, b catalog.ProductSummary) int { return dollarsFirst(a, b, amount(b, a)) },
	} {
		for _, perPage := range []int{24, 7} {
			all := walk[catalog.ProductSummary](t, e, "/store/products?sort="+sort, perPage, 60)
			seen := map[string]bool{}
			for _, p := range all {
				seen[p.Slug] = true
			}
			if len(seen) != 60 {
				t.Errorf("sort %s, %d per page: %d different products, want 60", sort, perPage, len(seen))
			}
			if !slices.IsSortedFunc(all, cmp) {
				t.Errorf("sort %s, %d per page: wrong order", sort, perPage)
			}
		}
	}

	// As on /v1/products: oldest first, 50 per page.
	var first httpx.ListResponse[catalog.ProductSummary]
	get(t, e, "/store/products", http.StatusOK, &first)
	if first.Sort != "created_at" || first.PerPage != 50 || len(first.Items) != 50 {
		t.Errorf("defaults: sort %s, per_page %d, %d items", first.Sort, first.PerPage, len(first.Items))
	}
}

func TestBadListParams(t *testing.T) {
	e := server.New(testutil.NewDeps(t))
	for _, path := range []string{"/store/products", "/store/vendors"} {
		for name, value := range map[string]string{"page": "0", "sort": "stock"} {
			r := testutil.NewClient(t, e).Do(http.MethodGet, path+"?"+name+"="+value, nil)
			testutil.Expect(t, r, http.StatusUnprocessableEntity)
			if f := testutil.Fields(t, r); len(f) != 1 || f[name] == "" {
				t.Errorf("%s with a wrong %s: fields %v", path, name, f)
			}
		}
	}
}

func TestCategoriesOfVendor(t *testing.T) {
	d := testutil.NewDeps(t)
	e := server.New(d)
	exec(t, d, `INSERT INTO categories (parent_id, name, slug, position) SELECT id, 'Tees', 'tees', 90 FROM categories WHERE slug = 'tops'`)
	exec(t, d, `INSERT INTO categories (parent_id, name, slug, position) SELECT id, 'Vests', 'vests', 91 FROM categories WHERE slug = 'tops'`)
	exec(t, d, `INSERT INTO vendors (org_id, name, slug) SELECT org_id, 'Small', 'small' FROM vendors LIMIT 1`)
	// On sale only in a subcategory; a draft in another category.
	exec(t, d, `INSERT INTO products (vendor_id, title, slug, status, price_cents)
		SELECT id, 'Sub Tee', 'sub-tee', 'active', 1000 FROM vendors WHERE slug = 'small'
		UNION ALL SELECT id, 'Hidden Hoodie', 'hidden-hoodie', 'draft', 1000 FROM vendors WHERE slug = 'small'`)
	exec(t, d, `INSERT INTO product_categories (product_id, category_id) SELECT p.id, c.id FROM products p JOIN categories c
		ON (p.slug, c.slug) IN (('sub-tee', 'tees'), ('hidden-hoodie', 'hoodies'))`)

	for _, category := range []string{"tops", "tees"} {
		var ps httpx.ListResponse[catalog.ProductSummary]
		get(t, e, "/store/products?vendor=small&category="+category, http.StatusOK, &ps)
		if ps.Total != 1 || len(ps.Items) != 1 || ps.Items[0].Slug != "sub-tee" {
			t.Errorf("products in %s: %+v", category, ps)
		}
	}

	slugs := func(query string) []string {
		t.Helper()
		var cats []catalog.Category
		get(t, e, "/store/categories"+query, http.StatusOK, &cats)
		if cats == nil {
			t.Fatalf("%s: null instead of []", query)
		}
		out := []string{}
		for _, c := range cats {
			if (c.Slug == "tees" || c.Slug == "vests") != (c.ParentSlug != nil && *c.ParentSlug == "tops") {
				t.Errorf("%s: parent of %s is %v", query, c.Slug, c.ParentSlug)
			}
			out = append(out, c.Slug)
		}
		return out
	}
	if got := slugs("?vendor=small"); !slices.Equal(got, []string{"tops", "tees"}) {
		t.Errorf("sold by the vendor: %v", got)
	}
	for _, query := range []string{"", "?vendor="} {
		if got := slugs(query); !slices.Equal(got, []string{"tops", "hoodies", "bottoms", "accessories", "tees", "vests"}) {
			t.Errorf("all categories (%q): %v", query, got)
		}
	}
	if got := slugs("?vendor=nobody"); len(got) != 0 {
		t.Errorf("unknown vendor: %v", got)
	}
	exec(t, d, `UPDATE vendors SET active = false WHERE slug = 'small'`)
	if got := slugs("?vendor=small"); len(got) != 0 {
		t.Errorf("inactive vendor: %v", got)
	}
}

func TestVendorDirectoryPages(t *testing.T) {
	d := testutil.NewDeps(t)
	e := server.New(d)
	exec(t, d, `INSERT INTO vendors (org_id, name, slug) SELECT v.org_id, 'Same Name', 'same-' || n
		FROM generate_series(1, 30) n, (SELECT org_id FROM vendors LIMIT 1) v`)
	exec(t, d, `INSERT INTO products (vendor_id, title, slug, status, price_cents)
		SELECT id, 'Tee', 'tee-' || slug, CASE WHEN slug = 'same-30' THEN 'draft' ELSE 'active' END, 1000 FROM vendors WHERE slug LIKE 'same-%'`)
	exec(t, d, `UPDATE vendors SET active = false WHERE slug = 'same-29'`)
	const total = 4 + 28 // the seed's; without the two that have nothing to show

	names := func(a, b catalog.VendorSummary) int {
		if a.Name == b.Name {
			return 0
		}
		if a.Name < b.Name {
			return -1
		}
		return 1
	}
	all := walk[catalog.VendorSummary](t, e, "/store/vendors?sort=name", 7, total)
	seen := map[string]bool{}
	for _, v := range all {
		seen[v.Slug] = true
	}
	if len(seen) != total || seen["same-29"] || seen["same-30"] || !slices.IsSortedFunc(all, names) {
		t.Errorf("pages gave %d different vendors: %+v", len(seen), all)
	}
	back := walk[catalog.VendorSummary](t, e, "/store/vendors?sort=-name", 7, total)
	if !slices.IsSortedFunc(back, func(a, b catalog.VendorSummary) int { return names(b, a) }) {
		t.Errorf("sort -name: %+v", back)
	}

	// Other websites still get one plain list.
	key, err := apiclient.NewKey()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.Q.CreateApiClient(t.Context(), db.CreateApiClientParams{Name: "Shop", Key: key, Origins: []string{}, Active: true}); err != nil {
		t.Fatal(err)
	}
	r := testutil.NewClient(t, e).Do(http.MethodGet, "/v1/vendors", nil, apiclient.KeyHeader, key)
	testutil.Expect(t, r, http.StatusOK)
	if v1 := testutil.Decode[[]catalog.VendorSummary](t, r); !slices.EqualFunc(v1, all, func(a, b catalog.VendorSummary) bool { return a.ID == b.ID }) {
		t.Errorf("/v1/vendors: %d vendors, want the same %d in the same order", len(v1), total)
	}
}
