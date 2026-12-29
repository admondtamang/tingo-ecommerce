package admin_test

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/google/uuid"
)

type shippingForm struct {
	ID           string    `json:"id"`
	UpdatedAt    time.Time `json:"updated_at"`
	WeightG      *int32    `json:"weight_g"`
	LengthMM     *int32    `json:"length_mm"`
	WidthMM      *int32    `json:"width_mm"`
	HeightMM     *int32    `json:"height_mm"`
	WeightUnit   string    `json:"weight_unit"`
	DimUnit      string    `json:"dim_unit"`
	FreeShipping bool      `json:"free_shipping"`
}

func TestProductShippingFields(t *testing.T) {
	d, e := setup(t, false)
	owner := signIn(t, e, "owner@knitlab.co")
	base := vendorPath(vendorID(t, d, "knitlab")) + "/products"
	product := func(extra map[string]any) map[string]any {
		m := map[string]any{"title": "Ship Tee", "status": "draft", "price_cents": 1000,
			"variants": []map[string]any{{"size": "M", "sku": "SHIP-M", "stock": 1}}}
		for k, v := range extra {
			m[k] = v
		}
		return m
	}

	// Defaults: nothing set, oz + mm, not free.
	p := testutil.Decode[shippingForm](t, owner.Do(http.MethodPost, base, product(nil)))
	if p.WeightG != nil || p.LengthMM != nil || p.WeightUnit != "oz" || p.DimUnit != "mm" || p.FreeShipping {
		t.Fatalf("defaults: %+v", p)
	}

	// Validation: partial dimensions, bad units, out-of-range values.
	r := owner.Do(http.MethodPost, base, product(map[string]any{"length_mm": 100, "weight_g": 0, "weight_unit": "lb", "dim_unit": "in"}))
	testutil.Expect(t, r, http.StatusUnprocessableEntity)
	f := testutil.Fields(t, r)
	for _, k := range []string{"width_mm", "height_mm", "weight_g", "weight_unit", "dim_unit"} {
		if f[k] == "" {
			t.Errorf("missing field error %q in %v", k, f)
		}
	}
	if f["length_mm"] != "" {
		t.Errorf("length is fine on its own: %v", f)
	}

	// Update with everything set (kg/cm remembered, values in g/mm).
	r = owner.Do(http.MethodPut, base+"/"+p.ID, product(map[string]any{
		"updated_at": p.UpdatedAt, "weight_g": 1500, "length_mm": 300, "width_mm": 200, "height_mm": 50,
		"weight_unit": "kg", "dim_unit": "cm", "free_shipping": true,
	}))
	testutil.Expect(t, r, http.StatusOK)
	got := testutil.Decode[shippingForm](t, owner.Do(http.MethodGet, base+"/"+p.ID, nil))
	if *got.WeightG != 1500 || *got.LengthMM != 300 || *got.HeightMM != 50 || got.WeightUnit != "kg" ||
		got.DimUnit != "cm" || !got.FreeShipping {
		t.Fatalf("saved: %+v", got)
	}
}

type vendorShipping struct {
	CodFeeCents           int64      `json:"cod_fee_cents"`
	OutsideValleyFeeCents *int64     `json:"outside_valley_fee_cents"`
	ShippingCarrier       string     `json:"shipping_carrier"` // null: ""
	ShipFromAddressID     *uuid.UUID `json:"ship_from_address_id"`
	ShipFrom              *struct {
		Line1     string `json:"line1"`
		StateCode string `json:"state_code"`
	} `json:"ship_from"`
}

func TestVendorShippingSettings(t *testing.T) {
	d, e := setup(t, false)
	path := vendorPath(vendorID(t, d, "knitlab")) + "/shipping"
	staff := signIn(t, e, "owner@knitlab.co")
	addr := map[string]any{"line1": "10 Mill St", "city": "Portland", "state": "Oregon", "postal_code": "97201", "country_code": "US"}

	// UPS needs a ship-from address; fee range checked; address validated with a prefix.
	r := staff.Do(http.MethodPut, path, map[string]any{"cod_fee_cents": -1, "shipping_carrier": "ups"})
	testutil.Expect(t, r, http.StatusUnprocessableEntity)
	if f := testutil.Fields(t, r); f["cod_fee_cents"] == "" || f["shipping_carrier"] == "" {
		t.Errorf("fields: %v", f)
	}
	r = staff.Do(http.MethodPut, path, map[string]any{"shipping_carrier": "", "ship_from": map[string]any{"line1": "x"}})
	if f := testutil.Fields(t, r); f["ship_from.city"] == "" || f["ship_from.country_code"] == "" {
		t.Errorf("ship_from fields: %v", f)
	}

	v := testutil.Decode[vendorShipping](t, staff.Do(http.MethodPut, path, map[string]any{"cod_fee_cents": 300, "shipping_carrier": "ups", "ship_from": addr}))
	if v.CodFeeCents != 300 || v.ShippingCarrier != "ups" || v.ShipFrom == nil || v.ShipFrom.StateCode != "OR" || v.ShipFromAddressID == nil {
		t.Fatalf("saved: %+v", v)
	}
	first := *v.ShipFromAddressID
	addr["line1"] = "12 Mill St"
	v = testutil.Decode[vendorShipping](t, staff.Do(http.MethodPut, path, map[string]any{"cod_fee_cents": 300, "shipping_carrier": "ups", "ship_from": addr}))
	if *v.ShipFromAddressID != first || v.ShipFrom.Line1 != "12 Mill St" {
		t.Errorf("second save updates the same row: %+v", v)
	}
	v = testutil.Decode[vendorShipping](t, staff.Do(http.MethodPut, path, map[string]any{"cod_fee_cents": 0, "shipping_carrier": ""}))
	if v.ShipFrom != nil || v.ShippingCarrier != "" || v.ShipFromAddressID != nil {
		t.Errorf("removed: %+v", v)
	}
	var n int
	_ = d.Pool.QueryRow(context.Background(), "SELECT count(*) FROM addresses WHERE id = $1", first).Scan(&n)
	if n != 0 {
		t.Error("removed ship-from row is deleted")
	}
}

// What the setting refuses. Nothing is saved in any of these cases.
func TestVendorShippingCarrier(t *testing.T) {
	d, e := setup(t, false)
	path := vendorPath(vendorID(t, d, "knitlab"))
	staff := signIn(t, e, "owner@knitlab.co")
	addr := map[string]any{"line1": "10 Mill St", "city": "Portland", "state": "Oregon", "postal_code": "97201", "country_code": "US"}
	testutil.Expect(t, staff.Do(http.MethodPut, path+"/shipping", map[string]any{"cod_fee_cents": 300, "shipping_carrier": "ups", "ship_from": addr}), http.StatusOK)

	r := staff.Do(http.MethodPut, path+"/shipping", map[string]any{"cod_fee_cents": 100, "shipping_carrier": "dhl", "ship_from": addr})
	testutil.Expect(t, r, http.StatusUnprocessableEntity)
	if testutil.Fields(t, r)["shipping_carrier"] == "" {
		t.Errorf("unknown company: %s", r.Body)
	}
	// An admin tab opened before the release sends the old field. Its form shows only the main message.
	r = staff.Do(http.MethodPut, path+"/shipping", map[string]any{"cod_fee_cents": 100, "ups_enabled": true, "ship_from": addr})
	testutil.Expect(t, r, http.StatusUnprocessableEntity)
	if b := string(r.Body); !strings.Contains(b, "page_outdated") || !strings.Contains(b, "Reload") || strings.Contains(b, "fields") {
		t.Errorf("old tab: %s", b)
	}
	if v := testutil.Decode[vendorShipping](t, staff.Do(http.MethodGet, path, nil)); v.CodFeeCents != 300 || v.ShippingCarrier != "ups" || v.ShipFrom == nil {
		t.Errorf("a refused save changed something: %+v", v)
	}
}

// A rupee vendor can charge another fee outside Kathmandu Valley.
func TestVendorOutsideValleyFee(t *testing.T) {
	d, e := setup(t, false)
	base := vendorPath(vendorID(t, d, "yangla-clothing"))
	owner := signIn(t, e, "owner@yangla.store")
	save := func(body map[string]any) *int64 {
		t.Helper()
		r := owner.Do(http.MethodPut, base+"/shipping", body)
		testutil.Expect(t, r, http.StatusOK)
		if v := testutil.Decode[vendorShipping](t, r); v.CodFeeCents != 15000 {
			t.Fatalf("inside fee: %s", r.Body)
		}
		return testutil.Decode[vendorShipping](t, owner.Do(http.MethodGet, base, nil)).OutsideValleyFeeCents
	}
	for _, fee := range []int64{0, 25000, 100_000} { // 0: free outside, not "one fee"
		if got := save(map[string]any{"cod_fee_cents": 15000, "outside_valley_fee_cents": fee, "shipping_carrier": ""}); got == nil || *got != fee {
			t.Fatalf("saved %v, want %d", got, fee)
		}
	}
	for _, fee := range []int64{-1, 100_001} {
		r := owner.Do(http.MethodPut, base+"/shipping", map[string]any{"cod_fee_cents": 15000, "outside_valley_fee_cents": fee, "shipping_carrier": ""})
		if f := testutil.Fields(t, r); r.Code != http.StatusUnprocessableEntity || f["outside_valley_fee_cents"] != "Enter a fee between 0 and Rs 1,000." {
			t.Fatalf("fee %d: %d %s", fee, r.Code, r.Body)
		}
	}
	if got := save(map[string]any{"cod_fee_cents": 15000, "outside_valley_fee_cents": nil, "shipping_carrier": ""}); got != nil {
		t.Fatalf("cleared: %d", *got)
	}
	save(map[string]any{"cod_fee_cents": 15000, "outside_valley_fee_cents": 25000, "shipping_carrier": ""})
	if got := save(map[string]any{"cod_fee_cents": 15000, "shipping_carrier": ""}); got != nil {
		t.Fatalf("left out: %d", *got)
	}

	// Switching to dollars drops it, and a dollar vendor can't set one.
	save(map[string]any{"cod_fee_cents": 15000, "outside_valley_fee_cents": 25000, "shipping_carrier": ""})
	r := owner.Do(http.MethodPut, base+"/currency", map[string]string{"currency": "USD"})
	testutil.Expect(t, r, http.StatusOK)
	if v := testutil.Decode[vendorShipping](t, r); v.CodFeeCents != 0 || v.OutsideValleyFeeCents != nil {
		t.Fatalf("switched: %s", r.Body)
	}
	r = owner.Do(http.MethodPut, base+"/shipping", map[string]any{"cod_fee_cents": 300, "outside_valley_fee_cents": 500, "shipping_carrier": ""})
	if f := testutil.Fields(t, r); r.Code != http.StatusUnprocessableEntity || f["outside_valley_fee_cents"] == "" {
		t.Fatalf("dollar vendor: %d %s", r.Code, r.Body)
	}
	if v := testutil.Decode[vendorShipping](t, owner.Do(http.MethodGet, base, nil)); v.CodFeeCents != 0 {
		t.Fatalf("a refused save changes nothing: %+v", v)
	}
}

func TestStandardPackage(t *testing.T) {
	_, e := setup(t, false)
	super := signIn(t, e, "admin@tingo.store")
	got := testutil.Decode[map[string]int](t, super.Do(http.MethodGet, "/admin/platform/settings/shipping", nil))
	if got["standard_weight_g"] != 454 || got["standard_length_mm"] != 300 {
		t.Fatalf("defaults: %v", got)
	}
	r := super.Do(http.MethodPut, "/admin/platform/settings/shipping", map[string]int{"standard_weight_g": 0, "standard_length_mm": 1, "standard_width_mm": 1, "standard_height_mm": 9999})
	if f := testutil.Fields(t, r); f["standard_weight_g"] == "" || f["standard_height_mm"] == "" {
		t.Errorf("fields: %v", f)
	}
	got = testutil.Decode[map[string]int](t, super.Do(http.MethodPut, "/admin/platform/settings/shipping",
		map[string]int{"standard_weight_g": 500, "standard_length_mm": 200, "standard_width_mm": 150, "standard_height_mm": 50}))
	if got["standard_weight_g"] != 500 {
		t.Errorf("saved: %v", got)
	}
	testutil.Expect(t, signIn(t, e, "owner@knitlab.co").Do(http.MethodGet, "/admin/platform/settings/shipping", nil), http.StatusNotFound)
}
