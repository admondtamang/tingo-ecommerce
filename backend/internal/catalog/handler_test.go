package catalog_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/catalog"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/admondtamang/simple-ecommerce/backend/internal/server"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/labstack/echo/v4"
)

func get(t *testing.T, e *echo.Echo, path string, wantStatus int, v any) {
	t.Helper()
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
	if rec.Code != wantStatus {
		t.Fatalf("GET %s: status %d: %s", path, rec.Code, rec.Body)
	}
	if err := json.Unmarshal(rec.Body.Bytes(), v); err != nil {
		t.Fatalf("decode %s: %v", rec.Body, err)
	}
}

func TestCatalog(t *testing.T) {
	e := server.New(testutil.NewDeps(t))

	t.Run("categories", func(t *testing.T) {
		var cats []catalog.Category
		get(t, e, "/store/categories", http.StatusOK, &cats)
		var slugs []string
		for _, c := range cats {
			if c.ParentSlug != nil {
				t.Fatalf("seed categories are top level: %+v", c)
			}
			slugs = append(slugs, c.Slug)
		}
		if !slices.Equal(slugs, []string{"tops", "hoodies", "bottoms", "accessories"}) {
			t.Fatalf("slugs: %v", slugs)
		}
	})

	t.Run("list products", func(t *testing.T) {
		var raw httpx.ListResponse[map[string]any]
		get(t, e, "/store/products", http.StatusOK, &raw)
		if len(raw.Items) != 10 || raw.Total != 10 {
			t.Fatalf("want 10 products, got %d of %d", len(raw.Items), raw.Total)
		}
		for _, k := range []string{"id", "slug", "title", "summary", "color", "image_url", "price", "currency", "compare_at_price", "vendor", "category_slugs"} {
			if _, ok := raw.Items[0][k]; !ok {
				t.Fatalf("product JSON missing %q: %v", k, raw.Items[0])
			}
		}

		var list httpx.ListResponse[catalog.ProductSummary]
		get(t, e, "/store/products", http.StatusOK, &list)
		ps := list.Items
		if ps[0].Slug != "white-tee" || ps[0].Price != 120000 || ps[0].Currency != "NPR" || ps[0].Vendor.Name != "Yangla Clothing" {
			t.Fatalf("first product: %+v", ps[0])
		}
		if !slices.Equal(ps[0].CategorySlugs, []string{"tops"}) {
			t.Fatalf("category slugs: %v", ps[0].CategorySlugs)
		}
		for _, p := range ps {
			if p.Slug == "relaxed-chino-pant" && (p.CompareAtPrice == nil || *p.CompareAtPrice != 8000) {
				t.Fatalf("compare_at_price: %+v", p)
			}
		}
	})

	t.Run("filter by category", func(t *testing.T) {
		var tops httpx.ListResponse[catalog.ProductSummary]
		get(t, e, "/store/products?category=tops", http.StatusOK, &tops)
		var slugs []string
		for _, p := range tops.Items {
			slugs = append(slugs, p.Slug)
		}
		slices.Sort(slugs)
		if !slices.Equal(slugs, []string{"black-tee", "french-terry-crewneck", "heavyweight-boxy-tee", "ophanim-black-tee", "ophanim-white-tee", "structured-overshirt", "white-tee"}) {
			t.Fatalf("tops: %v", slugs)
		}

		var none httpx.ListResponse[catalog.ProductSummary]
		get(t, e, "/store/products?category=nothing-here", http.StatusOK, &none)
		if none.Items == nil || len(none.Items) != 0 || none.Total != 0 {
			t.Fatalf("unknown category must return []: %v", none)
		}
	})

	t.Run("detail", func(t *testing.T) {
		var p catalog.ProductDetail
		get(t, e, "/store/products/heavyweight-boxy-tee", http.StatusOK, &p)
		if p.Title != "Heavyweight Boxy Tee" || p.Price != 3800 || p.Currency != "USD" || p.Description == "" || !p.CODEligible {
			t.Fatalf("detail: %+v", p)
		}
		if len(p.Categories) != 1 || p.Categories[0].Slug != "tops" || p.Categories[0].Name != "Tops" {
			t.Fatalf("categories: %+v", p.Categories)
		}
		if len(p.Variants) != 4 {
			t.Fatalf("variants: %+v", p.Variants)
		}
		xl := p.Variants[3]
		if xl.Size != "XL" || xl.InStock || xl.Stock != 0 || xl.SKU != "TG-TB-240-CHK-XL" {
			t.Fatalf("XL variant: %+v", xl)
		}
		if m := p.Variants[1]; m.Size != "M" || !m.InStock || m.Stock != 34 {
			t.Fatalf("M variant: %+v", m)
		}
	})

	t.Run("detail not found", func(t *testing.T) {
		var body struct{ Code string }
		get(t, e, "/store/products/no-such-product", http.StatusNotFound, &body)
		if body.Code != "not_found" {
			t.Fatalf("code: %q", body.Code)
		}
	})
}
