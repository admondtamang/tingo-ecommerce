package admin_test

import (
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
)

type apiClient struct {
	ID            string   `json:"id"`
	Name          string   `json:"name"`
	Key           string   `json:"key"`
	Origins       []string `json:"origins"`
	OrderURL      string   `json:"order_url"`
	EmailCustomer bool     `json:"email_customer"`
	EmailVendor   bool     `json:"email_vendor"`
	Active        bool     `json:"active"`
}

func TestAPIClientsAreForSuperAdmins(t *testing.T) {
	d, e := setup(t, false)
	const path = "/admin/platform/api-clients"
	body := map[string]any{"name": "Shop", "origins": []string{"https://shop.example"}}
	super := signIn(t, e, "admin@tingo.store")
	r := super.Do(http.MethodPost, path, body)
	testutil.Expect(t, r, http.StatusCreated)
	one := path + "/" + testutil.Decode[apiClient](t, r).ID

	owner, shopper, anon := signIn(t, e, "owner@knitlab.co"), signIn(t, e, "shopper@tingo.store"), testutil.NewClient(t, e)
	for name, c := range map[string]*testutil.Client{"vendor owner": owner, "shopper": shopper, "signed out": anon} {
		for _, r := range []testutil.Resp{c.Do(http.MethodGet, path, nil), c.Do(http.MethodPost, path, body), c.Do(http.MethodPut, one, body)} {
			if r.Code != http.StatusUnauthorized && r.Code != http.StatusForbidden && r.Code != http.StatusNotFound {
				t.Errorf("%s got %d: %s", name, r.Code, r.Body)
			}
		}
	}
	// Not while acting as a vendor either.
	testutil.Expect(t, super.Do(http.MethodPost, actPath(vendorID(t, d, "knitlab")), nil), http.StatusOK)
	testutil.Expect(t, super.Do(http.MethodGet, path, nil), http.StatusForbidden)

	var audited int
	if err := d.Pool.QueryRow(t.Context(), `SELECT count(*) FROM admin_audit WHERE route LIKE '%api-clients%'`).Scan(&audited); err != nil {
		t.Fatal(err)
	}
	if audited != 1 {
		t.Errorf("%d audit entries, want the one change", audited)
	}
}

func TestAPIClientSettings(t *testing.T) {
	_, e := setup(t, false)
	const path = "/admin/platform/api-clients"
	super := signIn(t, e, "admin@tingo.store")

	r := super.Do(http.MethodPost, path, map[string]any{
		"name":      "  Shop ",
		"origins":   []string{" https://Shop.example/ ", "https://shop.example:443", "", "http://localhost:3000"},
		"order_url": "https://shop.example/orders/{number}",
	})
	testutil.Expect(t, r, http.StatusCreated)
	cl := testutil.Decode[apiClient](t, r)
	if cl.Name != "Shop" || !strings.HasPrefix(cl.Key, "tingo_") || !cl.EmailCustomer || !cl.EmailVendor || !cl.Active {
		t.Errorf("created %+v", cl)
	}
	if !slices.Equal(cl.Origins, []string{"https://shop.example", "http://localhost:3000"}) {
		t.Errorf("origins %v", cl.Origins)
	}

	// A change leaves the key and what was not sent alone.
	r = super.Do(http.MethodPut, path+"/"+cl.ID, map[string]any{"email_vendor": false, "key": "tingo_mine"})
	testutil.Expect(t, r, http.StatusOK)
	got := testutil.Decode[apiClient](t, r)
	if got.Key != cl.Key || got.EmailVendor || !got.EmailCustomer || !got.Active || got.OrderURL != cl.OrderURL || len(got.Origins) != 2 {
		t.Errorf("updated %+v", got)
	}
	testutil.Expect(t, super.Do(http.MethodPut, path+"/00000000-0000-0000-0000-000000000001", map[string]any{"name": "x"}), http.StatusNotFound)

	many := make([]string, 11)
	for i := range many {
		many[i] = "https://s" + string(rune('a'+i)) + ".example"
	}
	for name, tc := range map[string]struct {
		field string
		body  map[string]any
	}{
		"no name":         {"name", map[string]any{"name": " "}},
		"http":            {"origins", map[string]any{"name": "x", "origins": []string{"http://shop.example"}}},
		"any website":     {"origins", map[string]any{"name": "x", "origins": []string{"*"}}},
		"wildcard":        {"origins", map[string]any{"name": "x", "origins": []string{"https://*.example"}}},
		"with a path":     {"origins", map[string]any{"name": "x", "origins": []string{"https://shop.example/a"}}},
		"null":            {"origins", map[string]any{"name": "x", "origins": []string{"null"}}},
		"user in address": {"origins", map[string]any{"name": "x", "origins": []string{"https://a@shop.example"}}},
		"too many":        {"origins", map[string]any{"name": "x", "origins": many}},
		"no number":       {"order_url", map[string]any{"name": "x", "order_url": "https://shop.example/orders"}},
		"script link":     {"order_url", map[string]any{"name": "x", "order_url": "javascript:alert({number})"}},
		"number in host":  {"order_url", map[string]any{"name": "x", "order_url": "https://{number}@evil.example/"}},
	} {
		r := super.Do(http.MethodPost, path, tc.body)
		if r.Code != http.StatusUnprocessableEntity || testutil.Fields(t, r)[tc.field] == "" {
			t.Errorf("%s: %d %s", name, r.Code, r.Body)
		}
	}

	list := testutil.Decode[struct {
		Items []apiClient `json:"items"`
		Total int         `json:"total"`
	}](t, super.Do(http.MethodGet, path+"?q=localhost&sort=name", nil))
	if list.Total != 1 || len(list.Items) != 1 || list.Items[0].ID != cl.ID {
		t.Errorf("list %+v", list)
	}
}
