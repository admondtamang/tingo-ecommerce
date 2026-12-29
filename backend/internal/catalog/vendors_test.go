package catalog_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/catalog"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/admondtamang/simple-ecommerce/backend/internal/server"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
)

func TestVendorPages(t *testing.T) {
	d := testutil.NewDeps(t)
	e := server.New(d)
	ctx := context.Background()

	var list httpx.ListResponse[catalog.VendorSummary]
	get(t, e, "/store/vendors", http.StatusOK, &list)
	if vs := list.Items; len(vs) != 4 || list.Total != 4 || list.PerPage != 24 || vs[0].Slug != "base-loom" || vs[0].ProductCount != 2 || vs[1].Description == "" {
		t.Fatalf("directory = %+v", list)
	}

	var v catalog.VendorProfile
	get(t, e, "/store/vendors/knitlab", http.StatusOK, &v)
	if v.Name != "KnitLab Studio" || v.BannerURL == "" || v.DispatchSLA != "24h" || !v.CODEnabled || v.ProductCount != 2 {
		t.Fatalf("profile = %+v", v)
	}

	// The vendor's products, with a link back to the vendor.
	var ps httpx.ListResponse[catalog.ProductSummary]
	get(t, e, "/store/products?vendor=knitlab", http.StatusOK, &ps)
	if len(ps.Items) != 2 || ps.Total != 2 {
		t.Fatalf("knitlab products = %+v", ps)
	}
	for _, p := range ps.Items {
		if p.Vendor.Slug != "knitlab" {
			t.Fatalf("vendor filter leaked %+v", p.Vendor)
		}
	}
	var pd catalog.ProductDetail
	get(t, e, "/store/products/french-terry-crewneck", http.StatusOK, &pd)
	if pd.Vendor.Slug != "knitlab" {
		t.Fatalf("product vendor = %+v", pd.Vendor)
	}

	// Only active products count; a vendor with none drops out of the directory.
	if _, err := d.Pool.Exec(ctx, "UPDATE products SET status = 'draft' WHERE slug = 'heavyweight-boxy-tee'"); err != nil {
		t.Fatal(err)
	}
	get(t, e, "/store/vendors/base-loom", http.StatusOK, &v)
	if v.ProductCount != 1 {
		t.Fatalf("active count = %d", v.ProductCount)
	}
	if _, err := d.Pool.Exec(ctx, "UPDATE products SET status = 'draft' WHERE slug = 'washed-twill-cap'"); err != nil {
		t.Fatal(err)
	}
	get(t, e, "/store/vendors", http.StatusOK, &list)
	if len(list.Items) != 3 || list.Total != 3 {
		t.Fatalf("directory with an empty vendor = %+v", list)
	}

	// An inactive vendor has no page and no products.
	if _, err := d.Pool.Exec(ctx, "UPDATE vendors SET active = false WHERE slug = 'northline'"); err != nil {
		t.Fatal(err)
	}
	var notFound map[string]any
	get(t, e, "/store/vendors/northline", http.StatusNotFound, &notFound)
	get(t, e, "/store/vendors/nobody", http.StatusNotFound, &notFound)
	get(t, e, "/store/products?vendor=northline", http.StatusOK, &ps)
	if len(ps.Items) != 0 || ps.Total != 0 {
		t.Fatalf("inactive vendor products = %+v", ps)
	}
}
