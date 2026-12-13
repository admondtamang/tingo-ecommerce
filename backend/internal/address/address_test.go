package address

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestCountryList(t *testing.T) {
	if n := len(countries); n != 249 {
		t.Fatalf("countries = %d, want 249 (ISO 3166-1 alpha-2)", n)
	}
	for _, c := range []string{"US", "NP", "CA", "GB"} {
		if !ValidCountry(c) {
			t.Errorf("%s should be valid", c)
		}
	}
	if ValidCountry("XX") || ValidCountry("us") {
		t.Error("XX and lower-case must be invalid")
	}
}

func TestNormalizeAndValidate(t *testing.T) {
	lat := 37.7
	a := Address{Line1: "  1  Main   St ", City: " San Francisco ", State: "california", PostalCode: " 94103",
		CountryCode: "us", Lat: &lat, PlaceID: "osm:N1"}
	a.Normalize()
	if a.Line1 != "1 Main St" || a.CountryCode != "US" || a.StateCode != "CA" || a.PostalCode != "94103" {
		t.Fatalf("normalize: %+v", a)
	}
	if a.Lat != nil || a.Lng != nil {
		t.Error("half-set coordinates must be dropped")
	}
	if a.Provider != ProviderManual || a.PlaceID != "" {
		t.Errorf("manual address keeps no place id: %+v", a)
	}
	if a.Formatted != "1 Main St, San Francisco, CA 94103, US" {
		t.Errorf("formatted = %q", a.Formatted)
	}
	if f := a.Validate(""); f != nil {
		t.Fatalf("valid address got %v", f)
	}

	cases := []struct {
		name  string
		a     Address
		field string
	}{
		{"no street", Address{City: "X", CountryCode: "NP"}, "line1"},
		{"no city", Address{Line1: "X", CountryCode: "NP"}, "city"},
		{"no country", Address{Line1: "X", City: "Y"}, "country_code"},
		{"bad country", Address{Line1: "X", City: "Y", CountryCode: "ZZ"}, "country_code"},
		{"US needs postal", Address{Line1: "X", City: "Y", State: "Texas", CountryCode: "US"}, "postal_code"},
		{"US needs state", Address{Line1: "X", City: "Y", PostalCode: "1", CountryCode: "US"}, "state"},
		{"too long", Address{Line1: strings.Repeat("a", 201), City: "Y", CountryCode: "NP"}, "line1"},
	}
	for _, c := range cases {
		c.a.Normalize()
		f := c.a.Validate("billing_")
		if _, ok := f["billing_"+c.field]; !ok {
			t.Errorf("%s: want error on billing_%s, got %v", c.name, c.field, f)
		}
	}
	np := Address{Line1: "Thamel Marg", City: "Kathmandu", CountryCode: "NP"} // Nepal: postal optional
	np.Normalize()
	if f := np.Validate(""); f != nil {
		t.Errorf("Nepal address without postal code: %v", f)
	}
}

const photonJSON = `{"features":[
 {"geometry":{"coordinates":[-122.41,37.77]},"properties":{"osm_type":"N","osm_id":42,"housenumber":"1","street":"Market Street",
  "district":"SoMa","city":"San Francisco","state":"California","postcode":"94103","countrycode":"US","name":"Shop"}},
 {"geometry":{"coordinates":[85.31,27.71]},"properties":{"osm_type":"W","osm_id":7,"name":"Thamel","locality":"Ward 26",
  "city":"Kathmandu","state":"Bagmati Province","countrycode":"NP"}},
 {"geometry":{"coordinates":[0,0]},"properties":{"name":"Ocean","countrycode":"XX"}},
 {"geometry":{"coordinates":[1,1]},"properties":{"name":"No city","countrycode":"US"}}
]}`

func TestGeocoderSearch(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.URL.Path != "/api/" || r.URL.Query().Get("q") == "" || r.Header.Get("User-Agent") == "" {
			t.Errorf("unexpected request %s ua=%q", r.URL, r.Header.Get("User-Agent"))
		}
		fmt.Fprint(w, photonJSON)
	}))
	defer srv.Close()

	g := NewGeocoder(srv.URL + "/")
	out, err := g.Search(context.Background(), "market", "", "en")
	if err != nil {
		t.Fatal(err)
	}
	if len(out) != 2 {
		t.Fatalf("want 2 usable results, got %d: %+v", len(out), out)
	}
	sf := out[0]
	if sf.Line1 != "1 Market Street" || sf.DependentLocality != "SoMa" || sf.StateCode != "CA" ||
		sf.PlaceID != "osm:N42" || sf.Provider != ProviderPhoton || *sf.Lat != 37.77 || *sf.Lng != -122.41 {
		t.Errorf("mapping: %+v", sf)
	}
	if ktm := out[1]; ktm.Line1 != "Thamel" || ktm.DependentLocality != "Ward 26" || ktm.CountryCode != "NP" {
		t.Errorf("mapping NP: %+v", ktm)
	}

	// Country filter, and the cache (same query twice = one upstream call).
	np, _ := g.Search(context.Background(), "x", "NP", "")
	np2, _ := g.Search(context.Background(), "X", "NP", "")
	if len(np) != 1 || len(np2) != 1 || calls.Load() != 2 {
		t.Errorf("filter/cache: %d %d calls=%d", len(np), len(np2), calls.Load())
	}
	g.now = func() time.Time { return time.Now().Add(25 * time.Hour) }
	_, _ = g.Search(context.Background(), "x", "NP", "")
	if calls.Load() != 3 {
		t.Errorf("expired entry must refetch, calls=%d", calls.Load())
	}
}

func TestGeocoderErrorsAndDisabled(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadGateway)
	}))
	defer srv.Close()
	if _, err := NewGeocoder(srv.URL).Search(context.Background(), "abc", "", ""); err == nil {
		t.Error("upstream 502 must be an error")
	}
	off := NewGeocoder("")
	if out, err := off.Search(context.Background(), "abc", "", ""); err != nil || len(out) != 0 || off.Enabled() {
		t.Errorf("disabled geocoder: %v %v", out, err)
	}
}
