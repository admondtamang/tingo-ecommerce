package shipping

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/address"
)

// UPS calls the UPS Rating and Tracking APIs (OAuth client credentials). Only
// UPS Ground (service 03) is quoted for now.
type UPS struct {
	baseURL       string
	clientID      string
	clientSecret  string
	accountNumber string
	client        *http.Client
	now           func() time.Time

	mu      sync.Mutex
	token   string
	expires time.Time
}

const (
	upsTestURL       = "https://wwwcie.ups.com"
	upsProductionURL = "https://onlinetools.ups.com"
	upsServiceGround = "03"
)

// NewUPS returns nil when the credentials are not all set (UPS is then off).
// env is "production" or anything else for the UPS test system; baseURL, when
// set, overrides both (tests).
func NewUPS(clientID, clientSecret, accountNumber, env, baseURL string) *UPS {
	if clientID == "" || clientSecret == "" || accountNumber == "" {
		return nil
	}
	if baseURL == "" {
		baseURL = upsTestURL
		if env == "production" {
			baseURL = upsProductionURL
		}
	}
	return &UPS{
		baseURL: strings.TrimRight(baseURL, "/"), clientID: clientID, clientSecret: clientSecret,
		accountNumber: accountNumber, client: &http.Client{Timeout: 5 * time.Second}, now: time.Now,
	}
}

// Rate quotes UPS Ground for one package. US origins use LBS/IN, others KGS/CM.
func (u *UPS) Rate(ctx context.Context, from, to address.Address, shipperName string, pkg Package) (int64, error) {
	if u == nil {
		return 0, ErrNotConfigured
	}
	raw, err := u.do(ctx, "rate", http.MethodPost, "/api/rating/v2403/Rate", u.rateRequest(from, to, shipperName, pkg))
	if err != nil {
		return 0, err
	}
	var out rateResponse
	if err := json.Unmarshal(raw, &out); err != nil {
		return 0, fmt.Errorf("ups rate: decode: %w", err)
	}
	rated := out.RateResponse.RatedShipment
	if len(rated) == 0 {
		return 0, fmt.Errorf("ups rate: no rated shipment")
	}
	tc := rated[0].TotalCharges
	if tc.CurrencyCode != "USD" {
		return 0, fmt.Errorf("ups rate: currency %q, want USD", tc.CurrencyCode)
	}
	return parseCents(tc.MonetaryValue)
}

// Error is UPS refusing a request.
type Error struct {
	Op      string // "sign-in", "rate" or "tracking"
	Status  int
	Message string // UPS's code and words
}

func (e *Error) Error() string {
	return fmt.Sprintf("ups %s: status %d: %s", e.Op, e.Status, e.Message)
}

// Refused reports that UPS answered and said no, as opposed to being down or busy.
func (e *Error) Refused() bool { return e.Status < 500 && e.Status != http.StatusTooManyRequests }

// do sends one signed-in request (body nil: none) and returns the 200 answer.
func (u *UPS) do(ctx context.Context, op, method, path string, body any) ([]byte, error) {
	tok, err := u.accessToken(ctx)
	if err != nil {
		return nil, err
	}
	var payload io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		payload = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, u.baseURL+path, payload)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+tok)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("transId", strconv.FormatInt(u.now().UnixNano(), 36))
	req.Header.Set("transactionSrc", "tingo")
	res, err := u.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("ups %s: %w", op, err)
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return nil, fmt.Errorf("ups %s: read: %w", op, err)
	}
	if res.StatusCode == http.StatusUnauthorized {
		u.mu.Lock()
		u.token = "" // fetch a new token next time
		u.mu.Unlock()
	}
	if res.StatusCode != http.StatusOK {
		return nil, &Error{Op: op, Status: res.StatusCode, Message: upsErrorMessage(raw)}
	}
	return raw, nil
}

// Check proves the credentials work for everything TINGO asks UPS: sign-in, a
// Ground quote billed to the account, and tracking.
func (u *UPS) Check(ctx context.Context) error {
	from := address.Address{Line1: "350 5th Ave", City: "New York", StateCode: "NY", PostalCode: "10118", CountryCode: "US"}
	to := address.Address{Line1: "1 Dr Carlton B Goodlett Pl", City: "San Francisco", StateCode: "CA", PostalCode: "94102", CountryCode: "US"}
	if _, err := u.Rate(ctx, from, to, "TINGO", Package{WeightG: 454, LengthMM: 300, WidthMM: 250, HeightMM: 100}); err != nil {
		return err
	}
	_, err := u.Track(ctx, "1Z12345E0205271688") // a sample number: any answer but a refusal will do
	var refused *Error
	if errors.As(err, &refused) && refused.Status == http.StatusBadRequest {
		return nil
	}
	return err
}

func (u *UPS) accessToken(ctx context.Context) (string, error) {
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.token != "" && u.now().Before(u.expires) {
		return u.token, nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, u.baseURL+"/security/v1/oauth/token",
		strings.NewReader(url.Values{"grant_type": {"client_credentials"}}.Encode()))
	if err != nil {
		return "", err
	}
	req.SetBasicAuth(u.clientID, u.clientSecret)
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("x-merchant-id", u.accountNumber)
	res, err := u.client.Do(req)
	if err != nil {
		return "", fmt.Errorf("ups token: %w", err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(res.Body, 1<<16))
	if res.StatusCode != http.StatusOK {
		return "", &Error{Op: "sign-in", Status: res.StatusCode, Message: upsErrorMessage(raw)}
	}
	var t struct {
		AccessToken string `json:"access_token"`
		ExpiresIn   string `json:"expires_in"` // seconds, as a string
	}
	if err := json.Unmarshal(raw, &t); err != nil || t.AccessToken == "" {
		return "", fmt.Errorf("ups token: bad response")
	}
	secs, _ := strconv.Atoi(t.ExpiresIn)
	if secs <= 0 {
		secs = 3600
	}
	u.token = t.AccessToken
	u.expires = u.now().Add(time.Duration(secs)*time.Second - time.Minute) // renew a minute early
	return u.token, nil
}

// ── Request / response shapes ────────────────────────────────────────

type upsAddress struct {
	AddressLine       []string `json:"AddressLine"`
	City              string   `json:"City"`
	StateProvinceCode string   `json:"StateProvinceCode,omitempty"`
	PostalCode        string   `json:"PostalCode,omitempty"`
	CountryCode       string   `json:"CountryCode"`
}

type upsCode struct {
	Code        string `json:"Code"`
	Description string `json:"Description,omitempty"`
}

func toUPSAddress(a address.Address) upsAddress {
	lines := []string{a.Line1}
	if a.Line2 != "" {
		lines = append(lines, a.Line2)
	}
	if a.DependentLocality != "" {
		lines = append(lines, a.DependentLocality)
	}
	return upsAddress{AddressLine: lines, City: a.City, StateProvinceCode: a.StateCode, PostalCode: a.PostalCode, CountryCode: a.CountryCode}
}

func (u *UPS) rateRequest(from, to address.Address, shipperName string, pkg Package) map[string]any {
	weightUnit, dimUnit := "KGS", "CM"
	weight, l, w, h := float64(pkg.WeightG)/1000, float64(pkg.LengthMM)/10, float64(pkg.WidthMM)/10, float64(pkg.HeightMM)/10
	if from.CountryCode == "US" {
		weightUnit, dimUnit = "LBS", "IN"
		weight, l, w, h = float64(pkg.WeightG)/453.59237, float64(pkg.LengthMM)/25.4, float64(pkg.WidthMM)/25.4, float64(pkg.HeightMM)/25.4
	}
	up := func(v float64) string { return strconv.FormatFloat(math.Ceil(v*10)/10, 'f', 1, 64) } // round up to 0.1
	shipper := toUPSAddress(from)
	return map[string]any{"RateRequest": map[string]any{
		"Request": map[string]any{"TransactionReference": map[string]string{"CustomerContext": "tingo"}},
		"Shipment": map[string]any{
			"Shipper":  map[string]any{"Name": shipperName, "ShipperNumber": u.accountNumber, "Address": shipper},
			"ShipFrom": map[string]any{"Name": shipperName, "Address": shipper},
			"ShipTo":   map[string]any{"Name": "Customer", "Address": toUPSAddress(to)},
			"PaymentDetails": map[string]any{"ShipmentCharge": []map[string]any{
				{"Type": "01", "BillShipper": map[string]string{"AccountNumber": u.accountNumber}},
			}},
			"Service":     upsCode{Code: upsServiceGround, Description: "Ground"},
			"NumOfPieces": "1",
			"Package": map[string]any{
				"PackagingType": upsCode{Code: "02", Description: "Package"},
				"Dimensions": map[string]any{
					"UnitOfMeasurement": upsCode{Code: dimUnit},
					"Length":            up(l), "Width": up(w), "Height": up(h),
				},
				"PackageWeight": map[string]any{"UnitOfMeasurement": upsCode{Code: weightUnit}, "Weight": up(weight)},
			},
		},
	}}
}

type rateResponse struct {
	RateResponse struct {
		RatedShipment ratedShipments `json:"RatedShipment"`
	} `json:"RateResponse"`
}

type ratedShipment struct {
	TotalCharges struct {
		CurrencyCode  string `json:"CurrencyCode"`
		MonetaryValue string `json:"MonetaryValue"`
	} `json:"TotalCharges"`
}

// ratedShipments accepts UPS's object-or-array encoding.
type ratedShipments []ratedShipment

func (r *ratedShipments) UnmarshalJSON(b []byte) error {
	if len(b) > 0 && b[0] == '[' {
		return json.Unmarshal(b, (*[]ratedShipment)(r))
	}
	var one ratedShipment
	if err := json.Unmarshal(b, &one); err != nil {
		return err
	}
	*r = ratedShipments{one}
	return nil
}

func upsErrorMessage(raw []byte) string {
	var e struct {
		Response struct {
			Errors []struct {
				Code    string `json:"code"`
				Message string `json:"message"`
			} `json:"errors"`
		} `json:"response"`
	}
	if json.Unmarshal(raw, &e) == nil && len(e.Response.Errors) > 0 {
		return e.Response.Errors[0].Code + " " + e.Response.Errors[0].Message
	}
	return "unexpected response"
}

// parseCents turns "12.3" / "12.34" into cents without floats.
func parseCents(s string) (int64, error) {
	s = strings.TrimSpace(s)
	whole, frac, _ := strings.Cut(s, ".")
	if len(frac) > 2 || whole == "" {
		return 0, fmt.Errorf("ups rate: bad amount %q", s)
	}
	frac = (frac + "00")[:2]
	w, err1 := strconv.ParseInt(whole, 10, 64)
	f, err2 := strconv.ParseInt(frac, 10, 64)
	if err1 != nil || err2 != nil || w < 0 {
		return 0, fmt.Errorf("ups rate: bad amount %q", s)
	}
	return w*100 + f, nil
}
