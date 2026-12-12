package admin

import (
	"strings"

	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/labstack/echo/v4"
)

// The vendor page (/vendors/:slug on the store), edited by the vendor's org
// members, owners and staff alike. Platform settings stay on /admin/platform.

type profileInput struct {
	Location    string `json:"location"`
	Description string `json:"description"`
	LogoURL     string `json:"logo_url"`
	BannerURL   string `json:"banner_url"`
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
	v, err := h.q.UpdateVendorProfile(c.Request().Context(), db.UpdateVendorProfileParams{
		ID: currentVendor(c).ID, Location: in.Location, Description: in.Description,
		LogoUrl: in.LogoURL, BannerUrl: in.BannerURL,
	})
	if err != nil {
		return err
	}
	c.Set(ctxVendor, v)
	return h.getVendor(c)
}
