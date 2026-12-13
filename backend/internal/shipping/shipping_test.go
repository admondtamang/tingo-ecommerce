package shipping

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/address"
)

func i32(v int32) *int32 { return &v }

func TestBuildPackage(t *testing.T) {
	std := Package{WeightG: 454, LengthMM: 300, WidthMM: 250, HeightMM: 100}
	items := []Item{
		{WeightG: i32(200), LengthMM: i32(350), WidthMM: i32(200), HeightMM: i32(30), Quantity: 2}, // full data
		{WeightG: i32(100), Quantity: 1},                                      // no size → standard size
		{Quantity: 1, FreeShipping: true},                                     // free: ignored
		{LengthMM: i32(10), WidthMM: i32(10), HeightMM: i32(10), Quantity: 1}, // no weight → standard weight
	}
	pkg, standard, ok := BuildPackage(items, std)
	want := Package{WeightG: 200*2 + 100 + 454, LengthMM: 350, WidthMM: 250, HeightMM: 30*2 + 100 + 10}
	if !ok || pkg != want {
		t.Fatalf("pkg = %+v, want %+v", pkg, want)
	}
	if fmt.Sprint(standard) != "[false true false true]" {
		t.Errorf("standard = %v", standard)
	}
	if _, _, ok := BuildPackage([]Item{{Quantity: 3, FreeShipping: true}}, std); ok {
		t.Error("all free shipping → nothing to ship")
	}
}

func TestParseCents(t *testing.T) {
	for in, want := range map[string]int64{"12.34": 1234, "12.3": 1230, "7": 700, " 0.05 ": 5} {
		if got, err := parseCents(in); err != nil || got != want {
			t.Errorf("%q → %d, %v; want %d", in, got, err, want)
		}
	}
	for _, bad := range []string{"", "1.234", "-1.00", "abc", ".5"} {
		if _, err := parseCents(bad); err == nil {
			t.Errorf("%q should fail", bad)
		}
	}
}

type fakeUPS struct {
	tokens, rates atomic.Int32
	lastRate      map[string]any
	rateStatus    int
	rateBody      string
}

func (f *fakeUPS) server(t *testing.T) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/security/v1/oauth/token":
			id, secret, ok := r.BasicAuth()
			if !ok || id != "cid" || secret != "secret" || r.Header.Get("x-merchant-id") != "ACCT1" ||
				r.FormValue("grant_type") != "client_credentials" {
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			f.tokens.Add(1)
			fmt.Fprintf(w, `{"access_token":"tok%d","expires_in":"14399","token_type":"Bearer"}`, f.tokens.Load())
		case "/api/rating/v2403/Rate":
			f.rates.Add(1)
			if !strings.HasPrefix(r.Header.Get("Authorization"), "Bearer tok") {
				t.Errorf("no bearer token")
			}
			_ = json.NewDecoder(r.Body).Decode(&f.lastRate)
			if f.rateStatus != 0 {
				w.WriteHeader(f.rateStatus)
			}
			fmt.Fprint(w, f.rateBody)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
}

var (
	portland = address.Address{Line1: "10 Mill St", City: "Portland", StateCode: "OR", PostalCode: "97201", CountryCode: "US"}
	sf       = address.Address{Line1: "1 Market St", Line2: "Apt 2", City: "San Francisco", StateCode: "CA", PostalCode: "94103", CountryCode: "US"}
)

func TestUPSRate(t *testing.T) {
	f := &fakeUPS{rateBody: `{"RateResponse":{"RatedShipment":{"TotalCharges":{"CurrencyCode":"USD","MonetaryValue":"12.87"}}}}`}
	srv := f.server(t)
	defer srv.Close()
	u := NewUPS("cid", "secret", "ACCT1", "", srv.URL)
	pkg := Package{WeightG: 1000, LengthMM: 300, WidthMM: 250, HeightMM: 100}

	cents, err := u.Rate(context.Background(), portland, sf, "KnitLab", pkg)
	if err != nil || cents != 1287 {
		t.Fatalf("rate = %d, %v", cents, err)
	}
	ship := f.lastRate["RateRequest"].(map[string]any)["Shipment"].(map[string]any)
	p := ship["Package"].(map[string]any)
	wt := p["PackageWeight"].(map[string]any)
	dims := p["Dimensions"].(map[string]any)
	if wt["Weight"] != "2.3" || wt["UnitOfMeasurement"].(map[string]any)["Code"] != "LBS" ||
		dims["Length"] != "11.9" || dims["UnitOfMeasurement"].(map[string]any)["Code"] != "IN" {
		t.Errorf("US origin uses LBS/IN rounded up: weight %v dims %v", wt, dims)
	}
	if ship["Service"].(map[string]any)["Code"] != "03" {
		t.Error("UPS Ground")
	}
	to := ship["ShipTo"].(map[string]any)["Address"].(map[string]any)
	if to["StateProvinceCode"] != "CA" || len(to["AddressLine"].([]any)) != 2 {
		t.Errorf("ship-to %v", to)
	}

	// Array form, token reused.
	f.rateBody = `{"RateResponse":{"RatedShipment":[{"TotalCharges":{"CurrencyCode":"USD","MonetaryValue":"9.5"}}]}}`
	if cents, err := u.Rate(context.Background(), portland, sf, "KnitLab", pkg); err != nil || cents != 950 || f.tokens.Load() != 1 {
		t.Errorf("array form: %d %v tokens=%d", cents, err, f.tokens.Load())
	}

	// Non-US origin: KGS/CM.
	np := address.Address{Line1: "Thamel", City: "Kathmandu", CountryCode: "NP"}
	_, _ = u.Rate(context.Background(), np, sf, "Yangla", pkg)
	p = f.lastRate["RateRequest"].(map[string]any)["Shipment"].(map[string]any)["Package"].(map[string]any)
	if p["PackageWeight"].(map[string]any)["Weight"] != "1.0" || p["Dimensions"].(map[string]any)["Length"] != "30.0" {
		t.Errorf("KGS/CM: %v", p)
	}

	// Errors: UPS error body, 401 forces a new token, wrong currency.
	f.rateStatus, f.rateBody = http.StatusBadRequest, `{"response":{"errors":[{"code":"111210","message":"The requested service is unavailable"}]}}`
	if _, err := u.Rate(context.Background(), portland, sf, "KnitLab", pkg); err == nil || !strings.Contains(err.Error(), "111210") {
		t.Errorf("error body: %v", err)
	}
	f.rateStatus = http.StatusUnauthorized
	_, _ = u.Rate(context.Background(), portland, sf, "KnitLab", pkg)
	f.rateStatus, f.rateBody = 0, `{"RateResponse":{"RatedShipment":{"TotalCharges":{"CurrencyCode":"EUR","MonetaryValue":"9.50"}}}}`
	if _, err := u.Rate(context.Background(), portland, sf, "KnitLab", pkg); err == nil || f.tokens.Load() != 2 {
		t.Errorf("EUR must fail and the 401 must have dropped the token: %v tokens=%d", err, f.tokens.Load())
	}
}

func TestUPSNotConfigured(t *testing.T) {
	u := NewUPS("cid", "", "ACCT1", "production", "")
	if u != nil {
		t.Fatal("missing secret → nil")
	}
	if _, err := u.Rate(context.Background(), portland, sf, "x", Package{}); !errors.Is(err, ErrNotConfigured) {
		t.Errorf("nil UPS: %v", err)
	}
	if NewUPS("a", "b", "c", "production", "").baseURL != upsProductionURL || NewUPS("a", "b", "c", "", "").baseURL != upsTestURL {
		t.Error("env picks the host")
	}
}
