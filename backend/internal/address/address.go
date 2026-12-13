// Package address owns structured postal addresses: the shared shape, its
// validation, the customer address book and the geocoder proxy used for
// autocomplete. See docs/plans/I-shipping.md (I1).
package address

import (
	"fmt"
	"strings"
	"unicode/utf8"
)

// Address is the structured address used everywhere (address book, cart,
// order snapshots). It matches FullAddress in web/lib/types.ts.
type Address struct {
	Line1             string   `json:"line1"`
	Line2             string   `json:"line2"`
	DependentLocality string   `json:"dependent_locality"` // ward, tole, neighbourhood
	City              string   `json:"city"`
	State             string   `json:"state"`
	StateCode         string   `json:"state_code"` // "CA", "ON"; derived for US/CA when empty
	PostalCode        string   `json:"postal_code"`
	CountryCode       string   `json:"country_code"` // ISO 3166-1 alpha-2
	Lat               *float64 `json:"lat"`
	Lng               *float64 `json:"lng"`
	PlaceID           string   `json:"place_id"` // provider id, e.g. "osm:W123"
	Provider          string   `json:"provider"` // "photon" or "manual"
	Formatted         string   `json:"formatted"`
}

const (
	ProviderManual = "manual"
	ProviderPhoton = "photon"
)

var maxLen = map[string]int{
	"line1": 200, "line2": 200, "dependent_locality": 100, "city": 100, "state": 100,
	"state_code": 10, "postal_code": 20, "place_id": 100, "formatted": 400,
}

// Normalize trims every field, upper-cases codes, fills a missing US/CA state
// code, drops half-set coordinates and defaults the provider.
func (a *Address) Normalize() {
	for _, p := range []*string{&a.Line1, &a.Line2, &a.DependentLocality, &a.City, &a.State, &a.PostalCode, &a.PlaceID, &a.Formatted} {
		*p = strings.Join(strings.Fields(*p), " ")
	}
	a.CountryCode = strings.ToUpper(strings.TrimSpace(a.CountryCode))
	a.StateCode = strings.ToUpper(strings.TrimSpace(a.StateCode))
	if a.StateCode == "" {
		a.StateCode = StateCode(a.CountryCode, a.State)
	}
	if (a.Lat == nil) != (a.Lng == nil) {
		a.Lat, a.Lng = nil, nil
	}
	if a.Provider != ProviderPhoton {
		a.Provider = ProviderManual
	}
	if a.Provider == ProviderManual {
		a.PlaceID = ""
	}
	if a.Formatted == "" {
		a.Formatted = a.Format()
	}
}

// Validate returns field errors keyed by prefix+field ("" or "billing_").
// Call Normalize first.
func (a Address) Validate(prefix string) map[string]string {
	f := a.ValidateDraft(prefix)
	if f == nil {
		f = map[string]string{}
	}
	if a.Line1 == "" {
		f[prefix+"line1"] = "Enter the street address."
	}
	if a.City == "" {
		f[prefix+"city"] = "Enter the city."
	}
	if a.CountryCode == "" {
		f[prefix+"country_code"] = "Choose a country."
	}
	if needsPostal[a.CountryCode] && a.PostalCode == "" {
		f[prefix+"postal_code"] = "Enter the postal code."
	}
	if needsState[a.CountryCode] && a.State == "" && a.StateCode == "" {
		f[prefix+"state"] = "Enter the state or province."
	}
	if len(f) == 0 {
		return nil
	}
	return f
}

// ValidateDraft checks only what is wrong in what was typed (lengths, an
// unknown country, coordinates), not what is missing: for saving a
// half-filled form, as the cart does while the customer types.
func (a Address) ValidateDraft(prefix string) map[string]string {
	f := map[string]string{}
	vals := map[string]string{
		"line1": a.Line1, "line2": a.Line2, "dependent_locality": a.DependentLocality, "city": a.City,
		"state": a.State, "state_code": a.StateCode, "postal_code": a.PostalCode, "place_id": a.PlaceID,
		"formatted": a.Formatted,
	}
	for k, v := range vals {
		if n := maxLen[k]; utf8.RuneCountInString(v) > n {
			f[prefix+k] = fmt.Sprintf("Must be at most %d characters.", n)
		}
	}
	if a.CountryCode != "" && !ValidCountry(a.CountryCode) {
		f[prefix+"country_code"] = "Choose a country from the list."
	}
	if a.Lat != nil && (*a.Lat < -90 || *a.Lat > 90 || *a.Lng < -180 || *a.Lng > 180) {
		f[prefix+"lat"] = "Location is out of range."
	}
	if len(f) == 0 {
		return nil
	}
	return f
}

// Format is a one-line human summary.
func (a Address) Format() string {
	parts := []string{a.Line1, a.Line2, a.DependentLocality, a.City, strings.TrimSpace(a.StateOrCode() + " " + a.PostalCode), a.CountryCode}
	out := parts[:0]
	for _, p := range parts {
		if p != "" {
			out = append(out, p)
		}
	}
	return strings.Join(out, ", ")
}

// Lines is the address as display lines (street, locality, "City, ST 12345",
// country code), empty parts left out. Same as addressLines in web/lib/format.ts.
func (a Address) Lines() []string {
	join := func(sep string, parts ...string) string {
		out := parts[:0]
		for _, p := range parts {
			if p != "" {
				out = append(out, p)
			}
		}
		return strings.Join(out, sep)
	}
	return strings.Split(join("\n", join(", ", a.Line1, a.Line2), a.DependentLocality,
		join(", ", a.City, join(" ", a.StateOrCode(), a.PostalCode)), a.CountryCode), "\n")
}

func (a Address) StateOrCode() string {
	if a.StateCode != "" {
		return a.StateCode
	}
	return a.State
}

// Countries where we insist on a postal code / state (UPS needs them).
var needsPostal = map[string]bool{"US": true, "CA": true, "GB": true, "AU": true, "IN": true, "DE": true, "FR": true}
var needsState = map[string]bool{"US": true, "CA": true, "AU": true}
