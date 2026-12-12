package admin_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/google/uuid"
)

func TestPlatformLists(t *testing.T) {
	d, e := setup(t, false)
	knitlab, baseLoom := vendorID(t, d, "knitlab"), vendorID(t, d, "base-loom")
	ctx := context.Background()

	// One order with a KnitLab item, one with a Base Loom item.
	crew, _ := variantStock(t, d, "TG-CR-FT-OAT-M")
	var loomVariant uuid.UUID
	if err := d.Pool.QueryRow(ctx, `SELECT pv.id FROM product_variants pv JOIN products p ON p.id = pv.product_id
		WHERE p.vendor_id = $1 AND p.status = 'active' AND pv.stock > 0 LIMIT 1`, baseLoom).Scan(&loomVariant); err != nil {
		t.Fatal(err)
	}
	placeOrder(t, e, crew, 1)
	placeOrder(t, e, loomVariant, 1)

	super := signIn(t, e, "admin@tingo.store")
	all := testutil.Decode[orderList](t, super.Do(http.MethodGet, "/admin/platform/orders", nil))
	if len(all.Orders) != 2 || all.Counts["all"] != 2 || all.Counts["pending"] != 2 {
		t.Fatalf("all orders = %+v", all)
	}
	one := testutil.Decode[orderList](t, super.Do(http.MethodGet, "/admin/platform/orders?vendor_id="+baseLoom.String(), nil))
	if len(one.Orders) != 1 || one.Orders[0].VendorName != "Base Loom Co." || one.Counts["all"] != 1 {
		t.Fatalf("base loom orders = %+v", one)
	}
	if l := testutil.Decode[orderList](t, super.Do(http.MethodGet, "/admin/platform/orders?status=collected", nil)); len(l.Orders) != 0 {
		t.Fatalf("collected = %+v", l.Orders)
	}
	testutil.Expect(t, super.Do(http.MethodGet, "/admin/platform/orders?vendor_id=x", nil), http.StatusUnprocessableEntity)
	testutil.Expect(t, super.Do(http.MethodGet, "/admin/platform/orders?status=lost", nil), http.StatusUnprocessableEntity)

	var total int
	_ = d.Pool.QueryRow(ctx, "SELECT count(*) FROM products").Scan(&total)
	type product struct {
		VendorID uuid.UUID `json:"vendor_id"`
	}
	if ps := testutil.Decode[page[product]](t, super.Do(http.MethodGet, "/admin/platform/products?per_page=100", nil)); ps.Total != total || len(ps.Items) != total {
		t.Fatalf("products = %d (total %d), want %d", len(ps.Items), ps.Total, total)
	}
	for _, p := range testutil.Decode[page[product]](t, super.Do(http.MethodGet, "/admin/platform/products?vendor_id="+knitlab.String(), nil)).Items {
		if p.VendorID != knitlab {
			t.Fatalf("filtered list has vendor %s", p.VendorID)
		}
	}

	// Super admins only, and not while acting.
	owner := signIn(t, e, "owner@knitlab.co")
	testutil.Expect(t, owner.Do(http.MethodGet, "/admin/platform/orders", nil), http.StatusNotFound)
	testutil.Expect(t, owner.Do(http.MethodGet, "/admin/platform/products", nil), http.StatusNotFound)
	testutil.Expect(t, super.Do(http.MethodPost, actPath(knitlab), nil), http.StatusOK)
	testutil.Expect(t, super.Do(http.MethodGet, "/admin/platform/orders", nil), http.StatusForbidden)
}
