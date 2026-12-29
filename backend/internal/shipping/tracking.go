package shipping

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

// Scan is what the carrier last said about a package (vendor_orders.tracking).
type Scan struct {
	Status    string     `json:"status"` // the carrier's words; "" = no scan yet
	Delivered bool       `json:"delivered"`
	Location  string     `json:"location"`
	ScannedAt *time.Time `json:"scanned_at"`
	Expected  *string    `json:"expected"` // YYYY-MM-DD; nil once delivered
}

// Tracking is a package's tracking as the pages show it (web/lib/types.ts Tracking).
type Tracking struct {
	Carrier string `json:"carrier"`
	Number  string `json:"number"`
	URL     string `json:"url"` // the package's page at the carrier
	Scan
}

var trackingNumber = regexp.MustCompile(`^1Z[0-9A-Z]{16}$`)

// ParseTrackingNumber accepts a UPS number as people paste it: any case, with spaces.
func ParseTrackingNumber(s string) (string, bool) {
	s = strings.ToUpper(strings.Join(strings.Fields(s), ""))
	return s, trackingNumber.MatchString(s)
}

// NewTracking joins a stored number and the carrier's stored answer; nil without a number.
func NewTracking(carrier, number *string, stored []byte) (*Tracking, error) {
	if carrier == nil || number == nil {
		return nil, nil
	}
	t := &Tracking{Carrier: *carrier, Number: *number}
	if t.Carrier == CarrierUPS {
		t.URL = "https://www.ups.com/track?tracknum=" + url.QueryEscape(t.Number)
	}
	if len(stored) > 0 {
		if err := json.Unmarshal(stored, &t.Scan); err != nil {
			return nil, fmt.Errorf("decode tracking: %w", err)
		}
	}
	return t, nil
}

type trackResponse struct {
	TrackResponse struct {
		Shipment []struct {
			Package []struct {
				CurrentStatus trackStatus `json:"currentStatus"`
				DeliveryDate  []struct {
					Type string `json:"type"`
					Date string `json:"date"`
				} `json:"deliveryDate"`
				Activity []struct {
					GMTDate  string      `json:"gmtDate"`
					GMTTime  string      `json:"gmtTime"`
					Status   trackStatus `json:"status"`
					Location struct {
						Address struct {
							City          string `json:"city"`
							StateProvince string `json:"stateProvince"`
							CountryCode   string `json:"countryCode"`
						} `json:"address"`
					} `json:"location"`
				} `json:"activity"` // newest first
			} `json:"package"`
		} `json:"shipment"`
	} `json:"trackResponse"`
}

type trackStatus struct {
	Type        string `json:"type"` // D = delivered
	Description string `json:"description"`
	Simple      string `json:"simplifiedTextDescription"`
}

// Track asks UPS where a package is. A number UPS doesn't know (yet) is an
// empty Scan, not an error: labels are often printed before the first scan.
func (u *UPS) Track(ctx context.Context, number string) (Scan, error) {
	raw, err := u.do(ctx, "tracking", http.MethodGet, "/api/track/v1/details/"+url.PathEscape(number)+"?locale=en_US&returnSignature=false", nil)
	var refused *Error
	if errors.As(err, &refused) && refused.Status == http.StatusNotFound {
		return Scan{}, nil
	}
	if err != nil {
		return Scan{}, err
	}
	var out trackResponse
	if err := json.Unmarshal(raw, &out); err != nil {
		return Scan{}, fmt.Errorf("ups tracking: decode: %w", err)
	}
	if len(out.TrackResponse.Shipment) == 0 || len(out.TrackResponse.Shipment[0].Package) == 0 {
		return Scan{}, nil
	}
	p := out.TrackResponse.Shipment[0].Package[0]
	st := p.CurrentStatus
	var s Scan
	if len(p.Activity) > 0 {
		a := p.Activity[0]
		if st == (trackStatus{}) {
			st = a.Status
		}
		var place []string
		for _, part := range []string{a.Location.Address.City, a.Location.Address.StateProvince, a.Location.Address.CountryCode} {
			if part = strings.TrimSpace(part); part != "" {
				place = append(place, part)
			}
		}
		s.Location = strings.Join(place, ", ")
		if t, err := time.Parse("20060102150405", a.GMTDate+strings.ReplaceAll(a.GMTTime, ":", "")); err == nil {
			s.ScannedAt = &t
		}
	}
	s.Status = strings.TrimSpace(st.Simple)
	if s.Status == "" {
		s.Status = strings.TrimSpace(st.Description)
	}
	s.Delivered = st.Type == "D"
	if !s.Delivered {
		for _, d := range p.DeliveryDate { // a rescheduled date (RDD) replaces the first promise (SDD)
			if t, err := time.Parse("20060102", d.Date); err == nil && d.Type != "DEL" && (s.Expected == nil || d.Type == "RDD") {
				day := t.Format(time.DateOnly)
				s.Expected = &day
			}
		}
	}
	return s, nil
}
