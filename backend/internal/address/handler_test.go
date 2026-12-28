package address_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/address"
	"github.com/admondtamang/simple-ecommerce/backend/internal/server"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
)

type list struct {
	Items []address.Saved `json:"items"`
}

func signIn(t *testing.T, h http.Handler, email string) *testutil.Client {
	c := testutil.NewClient(t, h)
	testutil.Expect(t, c.Do(http.MethodPost, "/auth/login", map[string]string{"email": email, "password": "tingo-demo-pass"}), http.StatusOK)
	return c
}

func body(label, line1 string, def bool) map[string]any {
	return map[string]any{"label": label, "name": "Kira", "line1": line1, "city": "San Francisco",
		"state": "California", "postal_code": "94103", "country_code": "us", "is_default": def}
}

func TestAddressBook(t *testing.T) {
	d := testutil.NewDeps(t)
	d.Cfg.GeocoderURL = ""
	h := server.New(d)

	testutil.Expect(t, testutil.NewClient(t, h).Do(http.MethodGet, "/store/account/addresses", nil), http.StatusUnauthorized)

	c := signIn(t, h, "shopper@tingo.store")
	home := testutil.Decode[address.Saved](t, c.Do(http.MethodPost, "/store/account/addresses", body("Home", "1 Main St", false)))
	if !home.IsDefault || home.CountryCode != "US" || home.StateCode != "CA" || home.Provider != "manual" {
		t.Fatalf("first address: %+v", home)
	}
	work := testutil.Decode[address.Saved](t, c.Do(http.MethodPost, "/store/account/addresses", body("Work", "9 Pine St", true)))
	l := testutil.Decode[list](t, c.Do(http.MethodGet, "/store/account/addresses", nil))
	if len(l.Items) != 2 || l.Items[0].ID != work.ID || !l.Items[0].IsDefault || l.Items[1].IsDefault {
		t.Fatalf("new default first, one default only: %+v", l.Items)
	}

	r := c.Do(http.MethodPost, "/store/account/addresses", map[string]any{"line1": "", "country_code": "ZZ"})
	testutil.Expect(t, r, http.StatusUnprocessableEntity)
	if f := testutil.Fields(t, r); f["line1"] == "" || f["city"] == "" || f["country_code"] == "" {
		t.Errorf("field errors: %v", f)
	}

	up := testutil.Decode[address.Saved](t, c.Do(http.MethodPut, "/store/account/addresses/"+home.ID.String(), body("Home", "2 Main St", false)))
	if up.Line1 != "2 Main St" || up.IsDefault {
		t.Errorf("update keeps default flag as is: %+v", up)
	}

	// Another customer can't see or touch them.
	other := signIn(t, h, "owner@knitlab.co")
	if l := testutil.Decode[list](t, other.Do(http.MethodGet, "/store/account/addresses", nil)); len(l.Items) != 0 {
		t.Errorf("other user sees %d addresses", len(l.Items))
	}
	testutil.Expect(t, other.Do(http.MethodPut, "/store/account/addresses/"+home.ID.String(), body("x", "x", false)), http.StatusNotFound)
	testutil.Expect(t, other.Do(http.MethodDelete, "/store/account/addresses/"+home.ID.String(), nil), http.StatusNotFound)
	testutil.Expect(t, other.Do(http.MethodPost, "/store/account/addresses/"+home.ID.String()+"/default", nil), http.StatusNotFound)

	// Make home default, then delete it: work is promoted.
	l = testutil.Decode[list](t, c.Do(http.MethodPost, "/store/account/addresses/"+home.ID.String()+"/default", nil))
	if !l.Items[0].IsDefault || l.Items[0].ID != home.ID {
		t.Fatalf("make default: %+v", l.Items)
	}
	testutil.Expect(t, c.Do(http.MethodDelete, "/store/account/addresses/"+home.ID.String(), nil), http.StatusNoContent)
	l = testutil.Decode[list](t, c.Do(http.MethodGet, "/store/account/addresses", nil))
	if len(l.Items) != 1 || l.Items[0].ID != work.ID || !l.Items[0].IsDefault {
		t.Fatalf("after deleting default: %+v", l.Items)
	}

	for i := 1; i < address.MaxPerUser; i++ {
		testutil.Expect(t, c.Do(http.MethodPost, "/store/account/addresses", body("", fmt.Sprintf("%d Elm St", i), false)), http.StatusCreated)
	}
	r = c.Do(http.MethodPost, "/store/account/addresses", body("", "One too many", false))
	if testutil.Expect(t, r, http.StatusConflict); testutil.ErrorCode(t, r) != "address_limit" {
		t.Errorf("limit code %s", testutil.ErrorCode(t, r))
	}
}

func TestAutocomplete(t *testing.T) {
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("q") == "boom" {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
		fmt.Fprint(w, `{"features":[{"geometry":{"coordinates":[85.31,27.71]},"properties":{"osm_type":"W","osm_id":7,
			"street":"Thamel Marg","city":"Kathmandu","countrycode":"NP"}}]}`)
	}))
	defer up.Close()

	d := testutil.NewDeps(t)
	d.Cfg.GeocoderURL = up.URL
	c := testutil.NewClient(t, server.New(d))

	type resp struct {
		Items   []address.Address `json:"items"`
		Enabled bool              `json:"enabled"`
	}
	r := testutil.Decode[resp](t, c.Do(http.MethodGet, "/store/geo/autocomplete?q=thamel&country=np", nil))
	if !r.Enabled || len(r.Items) != 1 || r.Items[0].Line1 != "Thamel Marg" || r.Items[0].PlaceID != "osm:W7" {
		t.Fatalf("autocomplete: %+v", r)
	}
	if r := testutil.Decode[resp](t, c.Do(http.MethodGet, "/store/geo/autocomplete?q=ab", nil)); len(r.Items) != 0 {
		t.Error("short queries answer no items without calling upstream")
	}
	testutil.Expect(t, c.Do(http.MethodGet, "/store/geo/autocomplete?q=thamel&country=zz", nil), http.StatusUnprocessableEntity)
	res := c.Do(http.MethodGet, "/store/geo/autocomplete?q=boom", nil)
	if testutil.Expect(t, res, http.StatusServiceUnavailable); testutil.ErrorCode(t, res) != "geocoder_unavailable" {
		t.Error("upstream failure code")
	}
}

func TestAutocompleteOff(t *testing.T) {
	d := testutil.NewDeps(t)
	d.Cfg.GeocoderURL = ""
	res := testutil.NewClient(t, server.New(d)).Do(http.MethodGet, "/store/geo/autocomplete?q=thamel", nil)
	testutil.Expect(t, res, http.StatusOK)
	if testutil.Decode[struct{ Enabled bool }](t, res).Enabled {
		t.Error("the checkout form must be told that address search is off")
	}
}
