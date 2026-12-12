package admin_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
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
