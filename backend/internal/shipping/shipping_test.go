package shipping

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/address"
	"github.com/admondtamang/simple-ecommerce/backend/internal/config"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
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
	trackStatus   int
	trackBody     string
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
		case "/api/track/v1/details/1Z12345E0205271688":
			w.WriteHeader(f.trackStatus)
			fmt.Fprint(w, f.trackBody)
		default:
			w.WriteHeader(http.StatusTeapot)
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

// TestUPSCheck: credentials count as working only when sign-in, a quote and
// tracking all work, and the error says who refused what.
func TestUPSCheck(t *testing.T) {
	const denied = `{"response":{"errors":[{"code":"250002","message":"Invalid Authentication Information."}]}}`
	const rate = `{"RateResponse":{"RatedShipment":{"TotalCharges":{"CurrencyCode":"USD","MonetaryValue":"12.87"}}}}`
	for name, tc := range map[string]struct {
		secret                  string
		rateStatus, trackStatus int
		wantOp                  string // "" = works
		refused                 bool
	}{
		"works":                         {"secret", 200, 200, "", false},
		"sample number not known":       {"secret", 200, 404, "", false},
		"sample number not liked":       {"secret", 200, 400, "", false},
		"wrong secret":                  {"nope", 200, 200, "sign-in", true},
		"app without Rating product":    {"secret", 401, 200, "rate", true},
		"account number not on the app": {"secret", 400, 200, "rate", true},
		"app without Tracking product":  {"secret", 200, 403, "tracking", true},
		"UPS down":                      {"secret", 503, 200, "rate", false},
		"too many requests":             {"secret", 200, 429, "tracking", false},
	} {
		t.Run(name, func(t *testing.T) {
			f := &fakeUPS{rateStatus: tc.rateStatus, rateBody: rate, trackStatus: tc.trackStatus, trackBody: `{}`}
			if tc.rateStatus != 200 {
				f.rateBody = denied
			}
			srv := f.server(t)
			defer srv.Close()
			err := NewUPS("cid", tc.secret, "ACCT1", "", srv.URL).Check(context.Background())
			if tc.wantOp == "" {
				if err != nil {
					t.Fatalf("want ok, got %v", err)
				}
				return
			}
			var e *Error
			if !errors.As(err, &e) || e.Op != tc.wantOp || e.Refused() != tc.refused {
				t.Fatalf("got %v, want %s refused=%v", err, tc.wantOp, tc.refused)
			}
		})
	}
	if err := NewUPS("cid", "secret", "ACCT1", "", "http://127.0.0.1:1").Check(context.Background()); err == nil || errors.As(err, new(*Error)) {
		t.Errorf("no connection is not a refusal: %v", err)
	}
}

func TestUPSTrack(t *testing.T) {
	str := func(s string) *string { return &s }
	at := func(s string) *time.Time { v, _ := time.Parse(time.RFC3339, s); return &v }
	const moving = `{"trackResponse":{"shipment":[{"package":[{
		"currentStatus":{"type":"I","description":"In Transit","simplifiedTextDescription":"On the Way"},
		"deliveryDate":[{"type":"SDD","date":"20261230"},{"type":"RDD","date":"20261231"}],
		"activity":[{"gmtDate":"20261229","gmtTime":"04:12:30","status":{"type":"I","description":"Departed from Facility"},
		             "location":{"address":{"city":"Louisville","stateProvince":"KY","countryCode":"US"}}},
		            {"gmtDate":"20261228","gmtTime":"010000","location":{"address":{"city":"Portland"}}}]}]}]}}`
	for name, tc := range map[string]struct {
		status int
		body   string
		want   Scan
	}{
		"on its way, new date wins": {200, moving, Scan{Status: "On the Way", Location: "Louisville, KY, US", ScannedAt: at("2026-12-29T04:12:30Z"), Expected: str("2026-12-31")}},
		"delivered": {200, `{"trackResponse":{"shipment":[{"package":[{"currentStatus":{"type":"D","description":"DELIVERED "},
			"deliveryDate":[{"type":"DEL","date":"20261231"}],"activity":[{"location":{"address":{"countryCode":"US"}}}]}]}]}}`,
			Scan{Status: "DELIVERED", Delivered: true, Location: "US"}},
		"only activity": {200, `{"trackResponse":{"shipment":[{"package":[{"activity":[{"status":{"type":"M","description":"Label created"}}]}]}]}}`,
			Scan{Status: "Label created"}},
		"known, no scan": {200, `{"trackResponse":{"shipment":[{"warnings":[{"code":"TW0001","message":"Tracking Information Not Found"}]}]}}`, Scan{}},
		"unknown number": {404, `{"response":{"errors":[{"code":"TW0001","message":"Tracking Information Not Found"}]}}`, Scan{}},
	} {
		t.Run(name, func(t *testing.T) {
			srv := (&fakeUPS{trackStatus: tc.status, trackBody: tc.body}).server(t)
			defer srv.Close()
			got, err := NewUPS("cid", "secret", "ACCT1", "", srv.URL).Track(context.Background(), "1Z12345E0205271688")
			if err != nil || !reflect.DeepEqual(got, tc.want) {
				t.Errorf("got %+v, %v\nwant %+v", got, err, tc.want)
			}
		})
	}
	f := &fakeUPS{trackStatus: 401, trackBody: `{}`}
	srv := f.server(t)
	defer srv.Close()
	u := NewUPS("cid", "secret", "ACCT1", "", srv.URL)
	if _, err := u.Track(context.Background(), "1Z12345E0205271688"); err == nil {
		t.Error("401 is an error")
	}
	f.trackStatus = 200
	if _, err := u.Track(context.Background(), "1Z12345E0205271688"); err != nil || f.tokens.Load() != 2 {
		t.Errorf("an expired token is replaced: %v tokens=%d", err, f.tokens.Load())
	}
}

func TestParseTrackingNumber(t *testing.T) {
	if n, ok := ParseTrackingNumber(" 1z 1234 5e02 0527 1688\n"); !ok || n != "1Z12345E0205271688" {
		t.Errorf("pasted number: %q %v", n, ok)
	}
	for _, bad := range []string{"", "1Z", "1Z12345E020527168", "1Z12345E02052716888", "9400111899223197428490", "1Z12345E0205271688?x=1"} {
		if n, ok := ParseTrackingNumber(bad); ok {
			t.Errorf("%q accepted as %q", bad, n)
		}
	}
}

func TestCarrierCredentials(t *testing.T) {
	quiet := slog.New(slog.NewTextHandler(io.Discard, nil))
	key := func(b string) config.Config {
		return config.Config{SettingsKey: base64.StdEncoding.EncodeToString([]byte(strings.Repeat(b, 32)))}
	}
	cr := UPSCredentials{ClientID: "cid", ClientSecret: "s3cret", AccountNumber: "ACCT1"}
	c := NewCarriers(key("a"), quiet)
	one, err := c.Seal(cr)
	two, _ := c.Seal(cr)
	if err != nil || bytes.Equal(one, two) || bytes.Contains(one, []byte("s3cret")) || bytes.Contains(one, []byte("cid")) {
		t.Fatalf("sealed: %x %x %v", one, two, err)
	}
	row := db.ShippingCarrier{Carrier: CarrierUPS, Environment: "production", Credentials: one}
	if got, err := c.Open(row); err != nil || got != cr {
		t.Fatalf("open: %+v %v", got, err)
	}
	u := c.upsFor(row)
	if u == nil || u.baseURL != upsProductionURL || c.upsFor(row) != u {
		t.Error("same row keeps the same client and its token")
	}
	changed, test, broken := row, row, row
	changed.Credentials, test.Environment = two, "test"
	broken.Credentials = append([]byte{one[0] ^ 1}, one[1:]...)
	if v := c.upsFor(changed); v == nil || v == u {
		t.Error("new credentials need a new client")
	}
	if v := c.upsFor(test); v == nil || v.baseURL != upsTestURL {
		t.Error("test uses the test host")
	}
	for name, got := range map[string]*UPS{
		"changed bytes": c.upsFor(broken), "other key": NewCarriers(key("b"), quiet).upsFor(row), "no key": NewCarriers(config.Config{}, quiet).upsFor(row),
	} {
		if got != nil {
			t.Errorf("%s: UPS must be off", name)
		}
	}
	if v, err := (*Carriers)(nil).UPS(context.Background(), nil); v != nil || err != nil {
		t.Error("nil: UPS must be off")
	}
	if _, err := NewCarriers(config.Config{}, quiet).Seal(cr); !errors.Is(err, ErrNoSettingsKey) {
		t.Errorf("seal without a key: %v", err)
	}
}
