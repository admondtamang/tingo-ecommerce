package admin_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/server"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/google/uuid"
	"github.com/labstack/echo/v4"
)

// upsFake answers like UPS. secret is what it accepts; track is the tracking answer.
type upsFake struct {
	secret     atomic.Value // string
	noProducts atomic.Bool  // sign-in works, everything else is refused
	down       atomic.Bool
	tracks     atomic.Int32
	track      atomic.Value // func(number string) string
}

func newUPSFake(t *testing.T, secret string) (*upsFake, string) {
	f := &upsFake{}
	f.secret.Store(secret)
	f.track.Store(func(string) string { return scan("I", "On the Way", "Louisville") })
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		deny := func(code int, id, msg string) {
			w.WriteHeader(code)
			fmt.Fprintf(w, `{"response":{"errors":[{"code":%q,"message":%q}]}}`, id, msg)
		}
		if f.down.Load() {
			deny(http.StatusInternalServerError, "500", "down")
			return
		}
		if r.URL.Path == "/security/v1/oauth/token" {
			if _, pw, _ := r.BasicAuth(); pw != f.secret.Load() {
				deny(http.StatusUnauthorized, "10401", "ClientId is Invalid")
				return
			}
			fmt.Fprint(w, `{"access_token":"tok","expires_in":"14399"}`)
			return
		}
		if f.noProducts.Load() {
			deny(http.StatusUnauthorized, "250002", "Invalid Authentication Information.")
			return
		}
		if number, ok := strings.CutPrefix(r.URL.Path, "/api/track/v1/details/"); ok {
			f.tracks.Add(1)
			fmt.Fprint(w, f.track.Load().(func(string) string)(number))
			return
		}
		fmt.Fprint(w, `{"RateResponse":{"RatedShipment":{"TotalCharges":{"CurrencyCode":"USD","MonetaryValue":"12.90"}}}}`)
	}))
	t.Cleanup(srv.Close)
	return f, srv.URL
}

func scan(kind, status, city string) string {
	return fmt.Sprintf(`{"trackResponse":{"shipment":[{"package":[{"currentStatus":{"type":%q,"simplifiedTextDescription":%q},
		"deliveryDate":[{"type":"SDD","date":"20261231"}],
		"activity":[{"gmtDate":"20261229","gmtTime":"041230","location":{"address":{"city":%q}}}]}]}]}}`, kind, status, city)
}

const upsPath = "/admin/platform/settings/carriers/ups"

type upsView struct {
	Carrier       string `json:"carrier"`
	CanSave       bool   `json:"can_save"`
	SecretSaved   bool   `json:"secret_saved"`
	ClientID      string `json:"client_id"`
	AccountNumber string `json:"account_number"`
	Environment   string `json:"environment"`
}

func TestCarrierSettings(t *testing.T) {
	fake, url := newUPSFake(t, "top-secret-1")
	d := testutil.NewDeps(t)
	d.Cfg.SettingsKey, d.Cfg.UPSBaseURL = testutil.SettingsKey, url
	e := server.New(d)
	admin := signIn(t, e, "admin@tingo.store")
	creds := func(secret string) map[string]string {
		return map[string]string{"client_id": " my-client ", "client_secret": secret, "account_number": "a1b2c3", "environment": "production"}
	}
	saved := func() upsView { return testutil.Decode[upsView](t, admin.Do(http.MethodGet, upsPath, nil)) }

	if got := saved(); got != (upsView{Carrier: "ups", CanSave: true, Environment: "production"}) {
		t.Fatalf("nothing saved: %+v", got)
	}

	// Only super admins, and not while acting as a vendor.
	owner := signIn(t, e, "owner@knitlab.co")
	for _, m := range []string{http.MethodGet, http.MethodPut, http.MethodDelete} {
		testutil.Expect(t, owner.Do(m, upsPath, creds("top-secret-1")), http.StatusNotFound)
	}
	testutil.Expect(t, admin.Do(http.MethodPost, actPath(vendorID(t, d, "knitlab")), nil), http.StatusOK)
	testutil.Expect(t, admin.Do(http.MethodPut, upsPath, creds("top-secret-1")), http.StatusForbidden)
	testutil.Expect(t, admin.Do(http.MethodPost, "/admin/act/exit", nil), http.StatusOK)

	testutil.Expect(t, admin.Do(http.MethodGet, "/admin/platform/settings/carriers/pigeon", nil), http.StatusNotFound)

	// Missing fields, then every way UPS can say no: nothing is ever saved.
	r := admin.Do(http.MethodPut, upsPath, map[string]string{"environment": "live"})
	testutil.Expect(t, r, http.StatusUnprocessableEntity)
	for _, k := range []string{"client_id", "client_secret", "account_number", "environment"} {
		if testutil.Fields(t, r)[k] == "" {
			t.Errorf("no error on %s: %s", k, r.Body)
		}
	}
	refuse := func(name string, body map[string]string, status int, code, words string) {
		t.Helper()
		before := saved()
		r := admin.Do(http.MethodPut, upsPath, body)
		testutil.Expect(t, r, status)
		if testutil.ErrorCode(t, r) != code || !strings.Contains(string(r.Body), words) {
			t.Errorf("%s: %s", name, r.Body)
		}
		if after := saved(); after != before {
			t.Errorf("%s: saved anyway: %+v", name, after)
		}
	}
	refuse("wrong secret", creds("nope"), http.StatusUnprocessableEntity, "carrier_refused", "ClientId is Invalid")
	fake.noProducts.Store(true)
	refuse("no products", creds("top-secret-1"), http.StatusUnprocessableEntity, "carrier_refused", "Rating and Tracking")
	fake.noProducts.Store(false)
	fake.down.Store(true)
	refuse("down", creds("top-secret-1"), http.StatusServiceUnavailable, "carrier_unavailable", "Nothing was saved")
	fake.down.Store(false)

	// Saved: the running server offers UPS at once.
	knitlabShipsUPS(t, d)
	shop, token := upsShopper(t, d, e)
	options := func() string {
		r := shop.do(http.MethodGet, "/store/cart", nil, "Cart-Token", token)
		expect(t, r, http.StatusOK)
		var out []string
		for _, o := range decode[struct {
			Shipping struct {
				Options []struct {
					Method    string
					Available bool
					Total     int64
				}
			}
		}](t, r).Shipping.Options {
			out = append(out, fmt.Sprintf("%s %v %d", o.Method, o.Available, o.Total))
		}
		return strings.Join(out, ", ")
	}
	if got := options(); got != "cod true 300" {
		t.Fatalf("before: %s", got)
	}
	r = admin.Do(http.MethodPut, upsPath, creds("top-secret-1"))
	testutil.Expect(t, r, http.StatusOK)
	want := upsView{"ups", true, true, "my-client", "A1B2C3", "production"}
	if got := testutil.Decode[upsView](t, r); got != want || saved() != want {
		t.Fatalf("saved: %+v", got)
	}
	if got := options(); got != "cod true 300, ups true 1290" {
		t.Fatalf("after: %s", got)
	}

	// The secret is in no answer, not readable in the database, and not in the audit log.
	for _, path := range []string{upsPath, "/admin/platform/settings/shipping", "/admin/platform/audit"} {
		if b := admin.Do(http.MethodGet, path, nil).Body; bytes.Contains(b, []byte("top-secret")) || bytes.Contains(b, []byte("client_secret")) {
			t.Errorf("%s leaks the secret: %s", path, b)
		}
	}
	var row string
	if err := d.Pool.QueryRow(context.Background(), `SELECT carrier || environment || encode(credentials, 'escape') FROM shipping_carriers`).Scan(&row); err != nil || strings.Contains(row, "top-secret") || strings.Contains(row, "my-client") {
		t.Errorf("database row: %s %v", row, err)
	}

	// An empty secret keeps the saved one; a refused change keeps everything.
	body := creds("")
	body["environment"] = "test"
	testutil.Expect(t, admin.Do(http.MethodPut, upsPath, body), http.StatusOK)
	if got := saved(); !got.SecretSaved || got.Environment != "test" {
		t.Errorf("kept secret: %+v", got)
	}
	refuse("bad change", creds("nope"), http.StatusUnprocessableEntity, "carrier_refused", "Nothing was saved")

	testutil.Expect(t, admin.Do(http.MethodDelete, upsPath, nil), http.StatusOK)
	if got := saved(); got != (upsView{Carrier: "ups", CanSave: true, Environment: "production"}) {
		t.Errorf("turned off: %+v", got)
	}
	if got := options(); got != "cod true 300" {
		t.Errorf("turned off: %s", got)
	}
}

// Without SETTINGS_KEY nothing can be saved; with another key the saved secret
// is dead: UPS is off, the shop works, and the secret has to be typed again.
func TestCarrierSettingsKey(t *testing.T) {
	_, url := newUPSFake(t, "secret")
	d := testutil.NewDeps(t)
	testutil.SaveUPS(t, &d, url)
	body := map[string]string{"client_id": "cid", "client_secret": "", "account_number": "ACCT1", "environment": "test"}

	d.Cfg.SettingsKey = ""
	e := server.New(d)
	admin := signIn(t, e, "admin@tingo.store")
	r := admin.Do(http.MethodPut, upsPath, body)
	testutil.Expect(t, r, http.StatusServiceUnavailable)
	if testutil.ErrorCode(t, r) != "settings_key_missing" {
		t.Errorf("no key: %s", r.Body)
	}
	if got := testutil.Decode[upsView](t, admin.Do(http.MethodGet, upsPath, nil)); got.CanSave || got.SecretSaved || got.Environment != "test" {
		t.Errorf("no key: %+v", got)
	}

	d.Cfg.SettingsKey = "ZmVkY2JhOTg3NjU0MzIxMGZlZGNiYTk4NzY1NDMyMTA="
	e = server.New(d)
	admin = signIn(t, e, "admin@tingo.store")
	if got := testutil.Decode[upsView](t, admin.Do(http.MethodGet, upsPath, nil)); !got.CanSave || got.SecretSaved {
		t.Errorf("other key: %+v", got)
	}
	r = admin.Do(http.MethodPut, upsPath, body)
	testutil.Expect(t, r, http.StatusUnprocessableEntity)
	if testutil.Fields(t, r)["client_secret"] == "" {
		t.Errorf("other key: %s", r.Body)
	}
	upsShopper(t, d, e)
	body["client_secret"] = "secret"
	testutil.Expect(t, admin.Do(http.MethodPut, upsPath, body), http.StatusOK)
}

func knitlabShipsUPS(t *testing.T, d app.Deps) {
	t.Helper()
	if _, err := d.Pool.Exec(context.Background(), `
		WITH a AS (INSERT INTO addresses (vendor_id, line1, city, state, state_code, postal_code, country_code)
		           SELECT id, '10 Mill St', 'Portland', 'Oregon', 'OR', '97201', 'US' FROM vendors WHERE slug = 'knitlab'
		           RETURNING id, vendor_id)
		UPDATE vendors v SET shipping_carrier = 'ups', cod_fee_cents = 300, ship_from_address_id = a.id FROM a WHERE v.id = a.vendor_id`); err != nil {
		t.Fatal(err)
	}
}

// upsShopper is a guest with a KnitLab product and an address in the cart.
func upsShopper(t *testing.T, d app.Deps, e *echo.Echo) (*client, string) {
	t.Helper()
	var variant uuid.UUID
	if err := d.Pool.QueryRow(context.Background(), `SELECT v.id FROM product_variants v JOIN products p ON p.id = v.product_id
		WHERE p.slug = 'french-terry-crewneck' AND v.stock > 0 LIMIT 1`).Scan(&variant); err != nil {
		t.Fatal(err)
	}
	shop := &client{t: t, e: e}
	r := shop.do(http.MethodPost, "/store/cart/items", map[string]any{"variant_id": variant, "quantity": 1})
	expect(t, r, http.StatusOK)
	token := r.Headers.Get("Cart-Token")
	expect(t, shop.do(http.MethodPatch, "/store/cart/customer", map[string]any{"email": "ada@example.com", "name": "Ada", "address": map[string]string{
		"line1": "1 Main St", "city": "Austin", "state": "TX", "postal_code": "78701", "country_code": "US"}}, "Cart-Token", token), http.StatusOK)
	return shop, token
}

type tracking struct {
	Carrier                       string
	Number, URL, Status, Location string
	Delivered                     bool
	Expected                      *string
}

func TestOrderTracking(t *testing.T) {
	const one, two = "1Z12345E0205271688", "1Z12345E6605272234"
	ctx := context.Background()
	fake, url := newUPSFake(t, "secret")
	d := testutil.NewDeps(t)
	testutil.SaveUPS(t, &d, url)
	e := server.New(d)

	shop, token := upsShopper(t, d, e)
	r := shop.do(http.MethodGet, "/store/cart", nil, "Cart-Token", token)
	total := decode[struct{ Totals struct{ Total int64 } }](t, r).Totals.Total
	r = shop.do(http.MethodPost, "/store/checkout", map[string]any{"expected_total": total}, "Cart-Token", token)
	expect(t, r, http.StatusCreated)
	placed := decode[struct {
		Number    string `json:"number"`
		AccessKey string `json:"access_key"`
	}](t, r)
	var id uuid.UUID
	if err := d.Pool.QueryRow(ctx, `SELECT vo.id FROM vendor_orders vo JOIN orders o ON o.id = vo.order_id WHERE o.number = $1`, placed.Number).Scan(&id); err != nil {
		t.Fatal(err)
	}

	owner := signIn(t, e, "owner@knitlab.co")
	order := vendorPath(vendorID(t, d, "knitlab")) + "/orders/" + id.String()
	put := func(number string) testutil.Resp {
		return owner.Do(http.MethodPut, order+"/tracking", map[string]string{"carrier": "ups", "tracking_number": number})
	}
	vendorSees := func(r testutil.Resp) *tracking {
		t.Helper()
		testutil.Expect(t, r, http.StatusOK)
		return testutil.Decode[struct{ Tracking *tracking }](t, r).Tracking
	}
	shopperSees := func() *tracking {
		r := (&client{t: t, e: e}).do(http.MethodGet, "/store/orders/"+placed.Number+"?key="+placed.AccessKey, nil)
		expect(t, r, http.StatusOK)
		vos := decode[struct {
			VendorOrders []struct{ Tracking *tracking } `json:"vendor_orders"`
		}](t, r).VendorOrders
		return vos[0].Tracking
	}
	due := func() { // as if the last answer were old
		if _, err := d.Pool.Exec(ctx, `UPDATE vendor_orders SET tracking_next_check_at = now() WHERE id = $1 AND tracking_next_check_at IS NOT NULL`, id); err != nil {
			t.Fatal(err)
		}
	}
	asked := func(want int32, when string) {
		t.Helper()
		if n := fake.tracks.Load(); n != want {
			t.Fatalf("%s: UPS asked %d times, want %d", when, n, want)
		}
	}

	if shopperSees() != nil || fake.tracks.Load() != 0 {
		t.Fatal("no number: no tracking, UPS not asked")
	}
	r2 := put("9400111899223197428490")
	testutil.Expect(t, r2, http.StatusUnprocessableEntity)
	if testutil.Fields(t, r2)["tracking_number"] == "" {
		t.Errorf("bad number: %s", r2.Body)
	}
	r2 = owner.Do(http.MethodPut, order+"/tracking", map[string]string{"carrier": "pigeon", "tracking_number": one})
	testutil.Expect(t, r2, http.StatusUnprocessableEntity)
	other := signIn(t, e, "owner@yangla.store")
	testutil.Expect(t, other.Do(http.MethodPut, vendorPath(vendorID(t, d, "yangla-clothing"))+"/orders/"+id.String()+"/tracking",
		map[string]string{"carrier": "ups", "tracking_number": one}), http.StatusNotFound)
	testutil.Expect(t, owner.Do(http.MethodPut, vendorPath(vendorID(t, d, "northline"))+"/orders/"+id.String()+"/tracking", // same owner, wrong vendor
		map[string]string{"carrier": "ups", "tracking_number": one}), http.StatusNotFound)
	testutil.Expect(t, other.Do(http.MethodPut, order+"/tracking", map[string]string{"carrier": "ups", "tracking_number": one}), http.StatusNotFound)

	// Saving answers with UPS's status; pages opened after that use the stored one.
	got := vendorSees(put(" 1z 12345E 0205271688 "))
	if got == nil || got.Carrier != "ups" || got.Number != one || got.Status != "On the Way" || got.Location != "Louisville" || got.Expected == nil || *got.Expected != "2026-12-31" ||
		got.URL != "https://www.ups.com/track?tracknum="+one {
		t.Fatalf("saved: %+v", got)
	}
	if s := shopperSees(); s == nil || s.Status != "On the Way" {
		t.Fatalf("shopper: %+v", s)
	}
	asked(1, "fresh answer")

	// Old answer, many readers: one request.
	due()
	var wg sync.WaitGroup
	for range 12 {
		wg.Add(1)
		go func() { defer wg.Done(); shopperSees() }()
	}
	wg.Wait()
	asked(2, "12 readers")

	// UPS down: the last status stays and the page still opens.
	fake.down.Store(true)
	due()
	if s := shopperSees(); s == nil || s.Status != "On the Way" {
		t.Fatalf("UPS down: %+v", s)
	}
	fake.down.Store(false)

	// The vendor corrects the number while UPS is still answering for the old one.
	due()
	fake.track.Store(func(number string) string {
		if number == one {
			testutil.Expect(t, put(two), http.StatusOK)
			return scan("I", "Someone else's package", "Miami")
		}
		return scan("I", "On the Way", "Austin")
	})
	if s := shopperSees(); s == nil || s.Number != two || s.Location != "Austin" {
		t.Fatalf("number changed meanwhile: %+v", s)
	}

	// Delivered: shown, never asked again. The vendor's own status is untouched.
	due()
	fake.track.Store(func(string) string { return scan("D", "Delivered", "Austin") })
	if s := shopperSees(); s == nil || !s.Delivered || s.Expected != nil {
		t.Fatalf("delivered: %+v", s)
	}
	n := fake.tracks.Load()
	due()
	shopperSees()
	asked(n, "after delivery")
	if o := testutil.Decode[orderDetail](t, owner.Do(http.MethodGet, order, nil)); o.Status != "pending" {
		t.Errorf("UPS must not move the order: %s", o.Status)
	}

	// Removing it, then a final order that keeps what it has.
	if vendorSees(put("")) != nil || shopperSees() != nil {
		t.Error("removed")
	}
	put(one)
	testutil.Expect(t, owner.Do(http.MethodPatch, order, map[string]string{"status": "cancelled"}), http.StatusOK)
	r2 = put(two)
	testutil.Expect(t, r2, http.StatusConflict)
	if testutil.ErrorCode(t, r2) != "order_final" {
		t.Errorf("final: %s", r2.Body)
	}
	if _, err := d.Pool.Exec(ctx, `UPDATE vendor_orders SET tracking_next_check_at = now() WHERE id = $1`, id); err != nil {
		t.Fatal(err)
	}
	n = fake.tracks.Load()
	shopperSees()
	asked(n, "cancelled")
	var raw json.RawMessage
	if err := d.Pool.QueryRow(ctx, `SELECT tracking FROM vendor_orders WHERE id = $1`, id).Scan(&raw); err != nil || len(raw) == 0 {
		t.Errorf("stored answer: %s %v", raw, err)
	}
}
