package admin

import (
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"

	"github.com/admondtamang/simple-ecommerce/backend/internal/apiclient"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/labstack/echo/v4"
)

// ── Developer settings (plan S) ──────────────────────────────────────
// Other websites that sell through /v1. Orders point at them, so they are
// turned off, never deleted.

const maxOrigins = 10

type apiClientInput struct {
	Name          string   `json:"name"`
	Origins       []string `json:"origins"`
	OrderURL      string   `json:"order_url"` // with {number}; "" => no order link in the email
	EmailCustomer bool     `json:"email_customer"`
	EmailVendor   bool     `json:"email_vendor"`
	Active        bool     `json:"active"`
}

// originHost is a host as browsers send it: ASCII, lower case, maybe a port.
var originHost = regexp.MustCompile(`^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{1,5})?$`)

// webAddress parses an https address, or http on the developer's own machine.
func webAddress(s string) (*url.URL, bool) {
	u, err := url.Parse(s)
	if err != nil || u.User != nil || !originHost.MatchString(strings.ToLower(u.Host)) {
		return nil, false
	}
	local := u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1"
	return u, u.Scheme == "https" || (u.Scheme == "http" && local)
}

func (in *apiClientInput) validate() map[string]string {
	in.Name, in.OrderURL = strings.TrimSpace(in.Name), strings.TrimSpace(in.OrderURL)
	f := map[string]string{}
	if in.Name == "" || tooLong(in.Name, 100) {
		f["name"] = "Enter a name of 1–100 characters."
	}
	origins := []string{}
	for _, raw := range in.Origins {
		s := strings.TrimSpace(raw)
		if s == "" {
			continue
		}
		u, ok := webAddress(s)
		if !ok || strings.Trim(u.Path, "/") != "" || u.RawQuery != "" || u.Fragment != "" {
			f["origins"] = "Use addresses like https://shop.example, without a path: " + s
			break
		}
		// Browsers leave the default port out.
		host := strings.ToLower(u.Host)
		if u.Scheme == "https" {
			host = strings.TrimSuffix(host, ":443")
		} else {
			host = strings.TrimSuffix(host, ":80")
		}
		if o := u.Scheme + "://" + host; !slices.Contains(origins, o) {
			origins = append(origins, o)
		}
	}
	if len(origins) > maxOrigins {
		f["origins"] = "Use at most 10 addresses."
	}
	in.Origins = origins
	if in.OrderURL != "" {
		_, ok := webAddress(strings.ReplaceAll(in.OrderURL, "{number}", "TG-1"))
		if !ok || !strings.Contains(in.OrderURL, "{number}") || tooLong(in.OrderURL, 500) {
			f["order_url"] = "Use an address with {number} in it, like https://shop.example/orders/{number}."
		}
	}
	return f
}

func (h *handler) listAPIClients(c echo.Context) error {
	l, err := httpx.ParseList(c, httpx.ListSpec{Sorts: []string{"name", "created_at"}, DefaultSort: "-created_at"})
	if err != nil {
		return err
	}
	ctx := c.Request().Context()
	total, err := h.q.CountApiClients(ctx, l.Q)
	if err != nil {
		return err
	}
	rows, err := h.q.ListApiClients(ctx, db.ListApiClientsParams{Q: l.Q, Sort: l.Sort, Lim: l.Limit(), Off: l.Offset()})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, httpx.NewListResponse(l, rows, total))
}

func (h *handler) createAPIClient(c echo.Context) error {
	in := apiClientInput{EmailCustomer: true, EmailVendor: true, Active: true} // what is left out is on
	if err := httpx.Bind(c, &in); err != nil {
		return err
	}
	if f := in.validate(); len(f) > 0 {
		return httpx.Validation(f)
	}
	key, err := apiclient.NewKey()
	if err != nil {
		return err
	}
	cl, err := h.q.CreateApiClient(c.Request().Context(), db.CreateApiClientParams{
		Name: in.Name, Key: key, Origins: in.Origins, OrderUrl: in.OrderURL,
		EmailCustomer: in.EmailCustomer, EmailVendor: in.EmailVendor, Active: in.Active,
	})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusCreated, cl)
}

func (h *handler) updateAPIClient(c echo.Context) error {
	id, err := pathID(c, "Website")
	if err != nil {
		return err
	}
	ctx := c.Request().Context()
	cur, err := h.q.GetApiClient(ctx, id)
	if err != nil {
		return err // no row: 404
	}
	in := apiClientInput{ // what is left out stays
		Name: cur.Name, Origins: cur.Origins, OrderURL: cur.OrderUrl,
		EmailCustomer: cur.EmailCustomer, EmailVendor: cur.EmailVendor, Active: cur.Active,
	}
	if err := httpx.Bind(c, &in); err != nil {
		return err
	}
	if f := in.validate(); len(f) > 0 {
		return httpx.Validation(f)
	}
	cl, err := h.q.UpdateApiClient(ctx, db.UpdateApiClientParams{
		ID: id, Name: in.Name, Origins: in.Origins, OrderUrl: in.OrderURL,
		EmailCustomer: in.EmailCustomer, EmailVendor: in.EmailVendor, Active: in.Active,
	})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, cl)
}
