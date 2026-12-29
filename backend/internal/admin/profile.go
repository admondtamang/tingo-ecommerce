package admin

import (
	"cmp"
	"fmt"
	"maps"
	"net/http"
	"strings"

	"github.com/admondtamang/simple-ecommerce/backend/internal/address"
	"github.com/google/uuid"

	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/admondtamang/simple-ecommerce/backend/internal/shipping"
	"github.com/labstack/echo/v4"
)

// The vendor page (/vendors/:slug on the store), edited by the vendor's org
// members, owners and staff alike. Platform settings stay on /admin/platform.

const maxVendorPhotos = 6

type profileInput struct {
	Location    string   `json:"location"`
	Description string   `json:"description"`
	LogoURL     string   `json:"logo_url"`
	BannerURL   string   `json:"banner_url"`
	Theme       string   `json:"theme"`  // empty keeps the current theme
	Photos      []string `json:"photos"` // null keeps the current photos
}

func (in *profileInput) validate() map[string]string {
	in.Location = strings.TrimSpace(in.Location)
	in.Description = strings.TrimSpace(in.Description)
	in.LogoURL = strings.TrimSpace(in.LogoURL)
	in.BannerURL = strings.TrimSpace(in.BannerURL)
	f := map[string]string{}
	if tooLong(in.Location, 100) {
		f["location"] = "Use at most 100 characters."
	}
	if tooLong(in.Description, 1000) {
		f["description"] = "Use at most 1000 characters."
	}
	for key, v := range map[string]string{"logo_url": in.LogoURL, "banner_url": in.BannerURL} {
		if v != "" && (tooLong(v, 500) || !validImageURL(v)) {
			f[key] = "Use a site path like /vendors/logo.png or an https:// link."
		}
	}
	switch in.Theme {
	case "", "classic", "gallery":
	default:
		f["theme"] = "Choose one of the themes."
	}
	if len(in.Photos) > maxVendorPhotos {
		f["photos"] = fmt.Sprintf("Use at most %d photos.", maxVendorPhotos)
	}
	for i, p := range in.Photos {
		in.Photos[i] = strings.TrimSpace(p)
		if tooLong(in.Photos[i], 500) || !validImageURL(in.Photos[i]) {
			f["photos"] = fmt.Sprintf("Photo %d: use a site path like /vendors/photo.jpg or an https:// link.", i+1)
			break
		}
	}
	return f
}

func (h *handler) updateVendorProfile(c echo.Context) error {
	var in profileInput
	if err := httpx.Bind(c, &in); err != nil {
		return err
	}
	if f := in.validate(); len(f) > 0 {
		return httpx.Validation(f)
	}
	cur := currentVendor(c)
	if in.Photos == nil {
		in.Photos = cur.Photos
	}
	v, err := h.q.UpdateVendorProfile(c.Request().Context(), db.UpdateVendorProfileParams{
		ID: cur.ID, Location: in.Location, Description: in.Description,
		LogoUrl: in.LogoURL, BannerUrl: in.BannerURL, Theme: cmp.Or(in.Theme, cur.Theme), Photos: in.Photos,
	})
	if err != nil {
		return err
	}
	c.Set(ctxVendor, v)
	return h.getVendor(c)
}

// ── Shipping settings (plan I3) ──────────────────────────────────────
// Edited by the vendor's org members on the store page: the cash-on-delivery
// fee, whether the vendor ships with UPS, and the ship-from address UPS needs.

const maxCODFeeCents = 100_000 // $1,000 or Rs 1,000

type shippingInput struct {
	CODFeeCents           int64            `json:"cod_fee_cents"`
	OutsideValleyFeeCents *int64           `json:"outside_valley_fee_cents"` // nil: one fee everywhere
	ShippingCarrier       *string          `json:"shipping_carrier"`         // "ups" or "" (none); nil: a page from before plan T
	ShipFrom              *address.Address `json:"ship_from"`                // nil keeps no address (or removes it)
	Currency              string           `json:"currency"`                 // the one the fees were typed in; empty: the vendor's
}

func (h *handler) updateVendorShipping(c echo.Context) error {
	var in shippingInput
	if err := httpx.Bind(c, &in); err != nil {
		return err
	}
	if in.ShippingCarrier == nil { // saving would turn UPS off; that page has no field to show an error on
		return httpx.New(http.StatusUnprocessableEntity, "page_outdated", "This page is out of date. Reload the page, then save again.")
	}
	carrier := *in.ShippingCarrier
	v := currentVendor(c)
	f := map[string]string{}
	if in.CODFeeCents < 0 || in.CODFeeCents > maxCODFeeCents {
		f["cod_fee_cents"] = fmt.Sprintf("Enter a fee between 0 and %s.", cart.Money(maxCODFeeCents, v.Currency))
	}
	if out := in.OutsideValleyFeeCents; out != nil && (*out < 0 || *out > maxCODFeeCents) {
		f["outside_valley_fee_cents"] = fmt.Sprintf("Enter a fee between 0 and %s.", cart.Money(maxCODFeeCents, v.Currency))
	}
	if in.ShipFrom != nil {
		in.ShipFrom.Normalize()
		maps.Copy(f, in.ShipFrom.Validate("ship_from."))
	}
	switch {
	case carrier == "":
		in.ShippingCarrier = nil // stored as NULL
	case carrier != shipping.CarrierUPS:
		f["shipping_carrier"] = "Unknown delivery company."
	case in.ShipFrom == nil:
		f["shipping_carrier"] = "Add a ship-from address to ship with UPS."
	}
	if len(f) > 0 {
		return httpx.Validation(f)
	}

	ctx := c.Request().Context()
	tx, err := h.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := h.q.WithTx(tx)

	// Locking the vendor row serializes concurrent saves (one ship-from row per vendor).
	cur, err := q.LockVendor(ctx, v.ID)
	if err != nil {
		return fmt.Errorf("lock vendor: %w", err)
	}
	if err := checkCurrency(cmp.Or(in.Currency, cur.Currency), cur.Currency); err != nil {
		return err
	}
	if carrier == shipping.CarrierUPS && cur.Currency != cart.USD { // checked under the lock: a switch may have just happened
		return httpx.Validation(map[string]string{"shipping_carrier": "UPS is only for vendors that sell in USD."})
	}
	if in.OutsideValleyFeeCents != nil && cur.Currency != cart.NPR {
		return httpx.Validation(map[string]string{"outside_valley_fee_cents": "A fee outside Kathmandu Valley is only for vendors that sell in NPR."})
	}
	shipFrom := cur.ShipFromAddressID
	if in.ShipFrom != nil {
		a := *in.ShipFrom
		if shipFrom.Valid {
			_, err = q.UpdateVendorAddress(ctx, db.UpdateVendorAddressParams{
				ID: shipFrom.UUID, VendorID: uuid.NullUUID{UUID: v.ID, Valid: true},
				Line1: a.Line1, Line2: a.Line2, DependentLocality: a.DependentLocality, City: a.City, State: a.State,
				StateCode: a.StateCode, PostalCode: a.PostalCode, CountryCode: a.CountryCode, Lat: a.Lat, Lng: a.Lng,
				PlaceID: a.PlaceID, Provider: a.Provider, Formatted: a.Formatted,
			})
		} else {
			var row db.Address
			row, err = q.InsertAddress(ctx, db.InsertAddressParams{
				VendorID: uuid.NullUUID{UUID: v.ID, Valid: true}, Label: "Ship from", Name: v.Name,
				Line1: a.Line1, Line2: a.Line2, DependentLocality: a.DependentLocality, City: a.City, State: a.State,
				StateCode: a.StateCode, PostalCode: a.PostalCode, CountryCode: a.CountryCode, Lat: a.Lat, Lng: a.Lng,
				PlaceID: a.PlaceID, Provider: a.Provider, Formatted: a.Formatted,
			})
			shipFrom = uuid.NullUUID{UUID: row.ID, Valid: true}
		}
		if err != nil {
			return fmt.Errorf("save ship-from: %w", err)
		}
	} else if shipFrom.Valid {
		if err := q.DeleteVendorAddress(ctx, db.DeleteVendorAddressParams{ID: shipFrom.UUID, VendorID: uuid.NullUUID{UUID: v.ID, Valid: true}}); err != nil {
			return fmt.Errorf("delete ship-from: %w", err)
		}
		shipFrom = uuid.NullUUID{}
	}
	updated, err := q.UpdateVendorShipping(ctx, db.UpdateVendorShippingParams{
		ID: v.ID, CodFeeCents: in.CODFeeCents, OutsideValleyFeeCents: in.OutsideValleyFeeCents, ShippingCarrier: in.ShippingCarrier, ShipFromAddressID: shipFrom,
	})
	if err != nil {
		return fmt.Errorf("update vendor shipping: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}
	c.Set(ctxVendor, updated)
	return h.getVendor(c)
}

// ── Currency (plan O) ────────────────────────────────────────────────
// Switched by the vendor's owners. Prices typed in the old currency would be
// wrong numbers in the new one, so the products are hidden until repriced.

type currencySwitch struct {
	VendorDetail
	HiddenProducts int64 `json:"hidden_products"`
}

func (h *handler) updateVendorCurrency(c echo.Context) error {
	var in struct {
		Currency string `json:"currency"`
	}
	if err := httpx.Bind(c, &in); err != nil {
		return err
	}
	if in.Currency != cart.USD && in.Currency != cart.NPR {
		return httpx.Validation(map[string]string{"currency": "Choose USD or NPR."})
	}
	ctx := c.Request().Context()
	tx, err := h.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := h.q.WithTx(tx)

	v, err := q.LockVendor(ctx, currentVendor(c).ID)
	if err != nil {
		return fmt.Errorf("lock vendor: %w", err)
	}
	var hidden int64
	if v.Currency != in.Currency {
		if v, err = q.SwitchVendorCurrency(ctx, db.SwitchVendorCurrencyParams{ID: v.ID, Currency: in.Currency}); err != nil {
			return fmt.Errorf("switch currency: %w", err)
		}
		if hidden, err = q.HideVendorProducts(ctx, v.ID); err != nil {
			return fmt.Errorf("hide products: %w", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}
	c.Set(ctxVendor, v)
	d, err := h.vendorDetail(c)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, currencySwitch{d, hidden})
}

// ── Standard package (super admin) ───────────────────────────────────
// Products without weight or size are rated as this package.

type standardPackage struct {
	WeightG  int32 `json:"standard_weight_g"`
	LengthMM int32 `json:"standard_length_mm"`
	WidthMM  int32 `json:"standard_width_mm"`
	HeightMM int32 `json:"standard_height_mm"`
}

func toStandardPackage(s db.ShippingSetting) standardPackage {
	return standardPackage{s.StandardWeightG, s.StandardLengthMm, s.StandardWidthMm, s.StandardHeightMm}
}

func (h *handler) getShippingSettings(c echo.Context) error {
	s, err := h.q.GetShippingSettings(c.Request().Context())
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, toStandardPackage(s))
}

func (h *handler) updateShippingSettings(c echo.Context) error {
	var in standardPackage
	if err := httpx.Bind(c, &in); err != nil {
		return err
	}
	f := map[string]string{}
	if in.WeightG <= 0 || in.WeightG > maxWeightG {
		f["standard_weight_g"] = "Enter a weight above 0 and up to 1,000 kg."
	}
	for k, v := range map[string]int32{"standard_length_mm": in.LengthMM, "standard_width_mm": in.WidthMM, "standard_height_mm": in.HeightMM} {
		if v <= 0 || v > maxDimMM {
			f[k] = "Enter a size above 0 and up to 5 m."
		}
	}
	if len(f) > 0 {
		return httpx.Validation(f)
	}
	s, err := h.q.UpdateShippingSettings(c.Request().Context(), db.UpdateShippingSettingsParams{
		StandardWeightG: in.WeightG, StandardLengthMm: in.LengthMM, StandardWidthMm: in.WidthMM, StandardHeightMm: in.HeightMM,
	})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, toStandardPackage(s))
}
