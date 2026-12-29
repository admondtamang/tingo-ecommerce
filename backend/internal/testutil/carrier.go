package testutil

import (
	"context"
	"encoding/base64"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/shipping"
)

// SettingsKey is a SETTINGS_KEY for tests.
var SettingsKey = base64.StdEncoding.EncodeToString([]byte("0123456789abcdef0123456789abcdef"))

// SaveUPS turns UPS on with working credentials (cid, secret, ACCT1) for the fake UPS at url.
func SaveUPS(t testing.TB, d *app.Deps, url string) {
	t.Helper()
	d.Cfg.SettingsKey, d.Cfg.UPSBaseURL = SettingsKey, url
	sealed, err := shipping.NewCarriers(d.Cfg, d.Log).Seal(shipping.UPSCredentials{ClientID: "cid", ClientSecret: "secret", AccountNumber: "ACCT1"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.Q.SaveShippingCarrier(context.Background(), db.SaveShippingCarrierParams{Carrier: shipping.CarrierUPS, Environment: "test", Credentials: sealed}); err != nil {
		t.Fatal(err)
	}
}
