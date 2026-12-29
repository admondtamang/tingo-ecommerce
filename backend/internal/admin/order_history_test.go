package admin_test

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/google/uuid"
	"github.com/labstack/echo/v4"
)

const storeOrigin = "http://localhost:3000"

type placed struct {
	Number    string `json:"number"`
	AccessKey string `json:"access_key"`
}

// buy checks out one of each SKU as a guest. contact holds email and/or phone.
func buy(t *testing.T, d app.Deps, e *echo.Echo, contact map[string]string, skus ...string) placed {
	t.Helper()
	shop := &client{t: t, e: e}
	token := ""
	for _, sku := range skus {
		variant, _ := variantStock(t, d, sku)
		r := shop.do(http.MethodPost, "/store/cart/items", map[string]any{"variant_id": variant, "quantity": 1}, "Cart-Token", token)
		expect(t, r, http.StatusOK)
		if token == "" {
			token = r.Headers.Get("Cart-Token")
		}
	}
	customer := map[string]any{"name": "Ada Lovelace", "address": map[string]string{"line1": "12 Analytical St", "city": "Portland",
		"state": "OR", "postal_code": "97201", "country_code": "US"}}
	for k, v := range contact {
		customer[k] = v
	}
	expect(t, shop.do(http.MethodPatch, "/store/cart/customer", customer, "Cart-Token", token), http.StatusOK)
	r := shop.do(http.MethodPut, "/store/cart/shipping", map[string]string{"method": "cod", "area": "inside_valley"}, "Cart-Token", token)
	expect(t, r, http.StatusOK)
	total := decode[struct{ Totals struct{ Total int64 } }](t, r).Totals.Total
	r = shop.do(http.MethodPost, "/store/checkout", map[string]any{"expected_total": total}, "Cart-Token", token, "Origin", storeOrigin)
	expect(t, r, http.StatusCreated)
	return decode[placed](t, r)
}

// packagePath is the vendor API path of the vendor's share of an order.
func packagePath(t *testing.T, d app.Deps, number, vendor string) string {
	t.Helper()
	var id uuid.UUID
	if err := d.Pool.QueryRow(context.Background(), `SELECT vo.id FROM vendor_orders vo JOIN orders o ON o.id = vo.order_id
		JOIN vendors v ON v.id = vo.vendor_id WHERE o.number = $1 AND v.slug = $2`, number, vendor).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return vendorPath(vendorID(t, d, vendor)) + "/orders/" + id.String()
}

// column reads one text column, a row per line.
func column(t *testing.T, d app.Deps, sql string, args ...any) string {
	t.Helper()
	rows, err := d.Pool.Query(context.Background(), sql, args...)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			t.Fatal(err)
		}
		out = append(out, s)
	}
	if rows.Err() != nil {
		t.Fatal(rows.Err())
	}
	return strings.Join(out, "\n")
}

const eventsSQL = `SELECT kind || ' ' || was || '>' || value || ' by ' || actor_name || CASE WHEN by_admin THEN ' (admin)' ELSE '' END FROM order_events ORDER BY id`

var adaEmail = map[string]string{"email": "ada@example.com"}

const (
	trackOne = "1Z12345E0205271688"
	trackTwo = "1Z12345E6605272234"
)

func setTracking(c *testutil.Client, path, number string) testutil.Resp {
	return c.Do(http.MethodPut, path+"/tracking", map[string]string{"carrier": "ups", "tracking_number": number})
}

func setStatus(c *testutil.Client, path, status string) testutil.Resp {
	return c.Do(http.MethodPatch, path, map[string]string{"status": status})
}

// Every change to a package leaves one event naming who made it; a refused or empty change leaves none.
func TestOrderEvents(t *testing.T) {
	d, e := setup(t, false)
	o := buy(t, d, e, adaEmail, "TG-HD-420-CBL-M")
	path := packagePath(t, d, o.Number, "knitlab")
	if site := column(t, d, `SELECT site FROM orders`); site != storeOrigin {
		t.Errorf("site = %q", site)
	}

	owner, admin := signIn(t, e, "owner@knitlab.co"), signIn(t, e, "admin@tingo.store")
	ownerName, adminName := column(t, d, `SELECT name FROM users WHERE email = 'owner@knitlab.co'`), column(t, d, `SELECT name FROM users WHERE email = 'admin@tingo.store'`)

	testutil.Expect(t, setStatus(owner, path, "collected"), http.StatusConflict) // skips a step
	testutil.Expect(t, setTracking(owner, path, ""), http.StatusOK)              // nothing to remove
	testutil.Expect(t, setTracking(owner, path, trackOne), http.StatusOK)
	testutil.Expect(t, setTracking(owner, path, " "+strings.ToLower(trackOne)), http.StatusOK) // the same number
	testutil.Expect(t, setStatus(owner, path, "out_for_delivery"), http.StatusOK)
	testutil.Expect(t, setTracking(admin, path, trackTwo), http.StatusOK)
	testutil.Expect(t, setTracking(owner, path, ""), http.StatusOK)
	testutil.Expect(t, admin.Do(http.MethodPost, actPath(vendorID(t, d, "knitlab")), nil), http.StatusOK)
	testutil.Expect(t, setStatus(admin, path, "collected"), http.StatusOK) // while acting as the vendor
	testutil.Expect(t, setTracking(owner, path, trackOne), http.StatusConflict)

	want := strings.Join([]string{
		fmt.Sprintf("tracking >%s by %s", trackOne, ownerName),
		fmt.Sprintf("status pending>out_for_delivery by %s", ownerName),
		fmt.Sprintf("tracking %s>%s by %s (admin)", trackOne, trackTwo, adminName),
		fmt.Sprintf("tracking %s> by %s", trackTwo, ownerName),
		fmt.Sprintf("status out_for_delivery>collected by %s (admin)", adminName),
	}, "\n")
	if got := column(t, d, eventsSQL); got != want {
		t.Errorf("events:\n%s\nwant:\n%s", got, want)
	}
}

const statusEmailsSQL = `SELECT (payload->>'status') FROM outbox WHERE topic = 'email.package_status' ORDER BY id`

// The shopper hears when the package leaves, when it gets a tracking number after that, and when it is cancelled.
func TestPackageStatusQueued(t *testing.T) {
	d, e := setup(t, false)
	owner := signIn(t, e, "owner@knitlab.co")
	path := packagePath(t, d, buy(t, d, e, adaEmail, "TG-HD-420-CBL-M").Number, "knitlab")

	testutil.Expect(t, setTracking(owner, path, trackOne), http.StatusOK) // still pending: no email
	testutil.Expect(t, setStatus(owner, path, "out_for_delivery"), http.StatusOK)
	testutil.Expect(t, setTracking(owner, path, trackOne), http.StatusOK) // the same number: no email
	testutil.Expect(t, setTracking(owner, path, trackTwo), http.StatusOK)
	testutil.Expect(t, setTracking(owner, path, ""), http.StatusOK) // removed: no email
	if got := column(t, d, statusEmailsSQL); got != "out_for_delivery\nout_for_delivery" {
		t.Fatalf("queued:\n%s", got)
	}
	testutil.Expect(t, setStatus(owner, path, "collected"), http.StatusOK) // the shopper was there

	other := packagePath(t, d, buy(t, d, e, adaEmail, "TG-HD-420-CBL-M").Number, "knitlab")
	testutil.Expect(t, setStatus(owner, other, "cancelled"), http.StatusOK)
	if got := column(t, d, statusEmailsSQL); got != "out_for_delivery\nout_for_delivery\ncancelled" {
		t.Fatalf("queued:\n%s", got)
	}
}
