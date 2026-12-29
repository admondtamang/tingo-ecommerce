package database_test

import (
	"context"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
)

// Release T1 writes vendors.shipping_carrier, the version before it ups_enabled. Until T2 drops the old column a
// trigger keeps them in step, so nothing saved during the release or after a rollback is lost. T2 deletes this test.
func TestVendorCarrierColumnsStayInStep(t *testing.T) {
	d := testutil.NewDeps(t)
	const read = ` RETURNING currency || ' ' || ups_enabled || ' ' || COALESCE(shipping_carrier, 'none')`
	const knitlab = ` WHERE slug = 'knitlab'` + read
	const insert = `INSERT INTO vendors (org_id, name, slug, `
	for _, x := range []struct{ who, sql, want string }{
		{"old on", `UPDATE vendors SET ups_enabled = true` + knitlab, "USD true ups"},
		{"another column", `UPDATE vendors SET location = 'x'` + knitlab, "USD true ups"},
		{"old off", `UPDATE vendors SET ups_enabled = false` + knitlab, "USD false none"},
		{"new on", `UPDATE vendors SET shipping_carrier = 'ups'` + knitlab, "USD true ups"},
		{"new off", `UPDATE vendors SET shipping_carrier = NULL` + knitlab, "USD false none"},
		{"new on again", `UPDATE vendors SET shipping_carrier = 'ups'` + knitlab, "USD true ups"},
		{"old switch to rupees", `UPDATE vendors SET currency = 'NPR', ups_enabled = false` + knitlab, "NPR false none"},
		{"old UPS in rupees", `UPDATE vendors SET ups_enabled = true` + knitlab, "refused"},
		{"new UPS in rupees", `UPDATE vendors SET shipping_carrier = 'ups'` + knitlab, "refused"},
		{"back to dollars", `UPDATE vendors SET currency = 'USD', shipping_carrier = 'ups'` + knitlab, "USD true ups"},
		{"new switch to rupees", `UPDATE vendors SET currency = 'NPR', shipping_carrier = NULL` + knitlab, "NPR false none"},
		{"new vendor", insert + `location) SELECT org_id, 'A', 'a', '' FROM vendors WHERE slug = 'knitlab'` + read, "USD false none"},
		{"new vendor, old on", insert + `ups_enabled) SELECT org_id, 'B', 'b', true FROM vendors WHERE slug = 'knitlab'` + read, "USD true ups"},
		{"new vendor, new on", insert + `shipping_carrier) SELECT org_id, 'C', 'c', 'ups' FROM vendors WHERE slug = 'knitlab'` + read, "USD true ups"},
	} {
		var got string
		if err := d.Pool.QueryRow(context.Background(), x.sql).Scan(&got); err != nil {
			got = "refused"
			if x.want != got {
				t.Log(err)
			}
		}
		if got != x.want {
			t.Errorf("%s: %s, want %s", x.who, got, x.want)
		}
	}
}
