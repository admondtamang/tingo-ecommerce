package admin

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/admondtamang/simple-ecommerce/backend/internal/shipping"
	"github.com/jackc/pgx/v5"
	"github.com/labstack/echo/v4"
)

// Delivery companies (super admin, plan Q): /settings/carriers/:carrier. Only
// UPS exists today. Checkout and tracking read the saved row, so a change works
// at once.

// carrierSettings is web/lib/types.ts CarrierSettings. It never carries the secret.
type carrierSettings struct {
	Carrier       string `json:"carrier"`
	CanSave       bool   `json:"can_save"`
	SecretSaved   bool   `json:"secret_saved"` // true: the carrier is on
	ClientID      string `json:"client_id"`
	AccountNumber string `json:"account_number"`
	Environment   string `json:"environment"`
}

func requireCarrier(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		if c.Param("carrier") != shipping.CarrierUPS {
			return httpx.NotFound("Unknown delivery company.")
		}
		return next(c)
	}
}

// savedCarrier returns the stored row and its credentials; empty when nothing
// is saved. readable is false when the row doesn't open with SETTINGS_KEY.
func (h *handler) savedCarrier(ctx context.Context) (row db.ShippingCarrier, cr shipping.UPSCredentials, readable bool, err error) {
	row, err = h.q.GetShippingCarrier(ctx, shipping.CarrierUPS)
	if errors.Is(err, pgx.ErrNoRows) {
		return row, cr, false, nil
	}
	if err != nil {
		return row, cr, false, err
	}
	cr, openErr := h.carriers.Open(row)
	return row, cr, openErr == nil, nil
}

func (h *handler) getCarrier(c echo.Context) error {
	row, cr, readable, err := h.savedCarrier(c.Request().Context())
	if err != nil {
		return err
	}
	out := carrierSettings{Carrier: shipping.CarrierUPS, CanSave: h.carriers.CanSave(), SecretSaved: readable,
		ClientID: cr.ClientID, AccountNumber: cr.AccountNumber, Environment: row.Environment}
	if out.Environment == "" {
		out.Environment = "production"
	}
	return c.JSON(http.StatusOK, out)
}

func (h *handler) updateCarrier(c echo.Context) error {
	var in struct {
		shipping.UPSCredentials
		Environment string `json:"environment"`
	}
	if err := httpx.Bind(c, &in); err != nil {
		return err
	}
	if !h.carriers.CanSave() {
		return httpx.New(http.StatusServiceUnavailable, "settings_key_missing", "The server has no SETTINGS_KEY, so credentials can't be saved.")
	}
	ctx := c.Request().Context()
	in.ClientID, in.ClientSecret = strings.TrimSpace(in.ClientID), strings.TrimSpace(in.ClientSecret)
	in.AccountNumber = strings.ToUpper(strings.TrimSpace(in.AccountNumber))
	f := map[string]string{}
	if in.ClientSecret == "" { // keep the saved one
		row, cr, readable, err := h.savedCarrier(ctx)
		switch {
		case err != nil:
			return err
		case readable:
			in.ClientSecret = cr.ClientSecret
		case row.Carrier != "":
			f["client_secret"] = "The saved secret can't be read any more. Enter it again."
		default:
			f["client_secret"] = "Enter the client secret."
		}
	}
	if in.ClientID == "" {
		f["client_id"] = "Enter the client ID."
	}
	if in.AccountNumber == "" {
		f["account_number"] = "Enter the UPS account number."
	}
	for k, v := range map[string]string{"client_id": in.ClientID, "client_secret": in.ClientSecret, "account_number": in.AccountNumber} {
		if tooLong(v, 200) {
			f[k] = "Use at most 200 characters."
		}
	}
	if in.Environment != "production" && in.Environment != "test" {
		f["environment"] = "Choose live or test."
	}
	if len(f) > 0 {
		return httpx.Validation(f)
	}

	checkCtx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	if err := h.carriers.NewUPS(in.UPSCredentials, in.Environment).Check(checkCtx); err != nil {
		h.log.Warn("ups credentials not saved", "err", err)
		return upsCheckError(err)
	}
	sealed, err := h.carriers.Seal(in.UPSCredentials)
	if err != nil {
		return err
	}
	if _, err := h.q.SaveShippingCarrier(ctx, db.SaveShippingCarrierParams{Carrier: shipping.CarrierUPS, Environment: in.Environment, Credentials: sealed}); err != nil {
		return fmt.Errorf("save carrier: %w", err)
	}
	return h.getCarrier(c)
}

// upsCheckError tells "UPS says no" (fix the credentials) from "UPS is down" (try again).
func upsCheckError(err error) error {
	var e *shipping.Error
	if !errors.As(err, &e) || !e.Refused() {
		return httpx.New(http.StatusServiceUnavailable, "carrier_unavailable", "UPS didn't answer. Nothing was saved; please try again.")
	}
	msg := fmt.Sprintf("UPS refused the %s: %s. Nothing was saved.", map[string]string{"rate": "sample quote", "tracking": "tracking lookup"}[e.Op], strings.TrimRight(e.Message, "."))
	switch {
	case e.Op == "sign-in":
		msg = fmt.Sprintf("UPS refused the client ID or secret: %s. Nothing was saved.", strings.TrimRight(e.Message, "."))
	case e.Status == http.StatusUnauthorized || e.Status == http.StatusForbidden:
		msg += " UPS accepted the client ID and secret, so check that your app at developer.ups.com has the Rating and Tracking products."
	}
	return httpx.New(http.StatusUnprocessableEntity, "carrier_refused", msg)
}

func (h *handler) deleteCarrier(c echo.Context) error {
	if err := h.q.DeleteShippingCarrier(c.Request().Context(), shipping.CarrierUPS); err != nil {
		return fmt.Errorf("turn carrier off: %w", err)
	}
	return h.getCarrier(c)
}
