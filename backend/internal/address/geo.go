package address

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

// Geocoder turns a free-text query into address suggestions. Photon
// (OpenStreetMap, https://github.com/komoot/photon) is the only provider; the
// API proxies it so the browser never talks to it and we can swap it.
type Geocoder struct {
	baseURL string // "" disables autocomplete (manual entry only)
	client  *http.Client
	now     func() time.Time

	mu    sync.Mutex
	cache map[string]cacheEntry
}

type cacheEntry struct {
	at  time.Time
	out []Address
}

const (
	cacheTTL  = 24 * time.Hour
	cacheMax  = 2000
	maxResult = 6
)

func NewGeocoder(baseURL string) *Geocoder {
	return &Geocoder{
		baseURL: strings.TrimRight(baseURL, "/"),
		client:  &http.Client{Timeout: 4 * time.Second},
		now:     time.Now,
		cache:   map[string]cacheEntry{},
	}
}

func (g *Geocoder) Enabled() bool { return g.baseURL != "" }

// Search returns at most 6 suggestions. country (ISO alpha-2) filters results
// when set; lang is passed to Photon ("en", "de", "fr", or "default").
func (g *Geocoder) Search(ctx context.Context, q, country, lang string) ([]Address, error) {
	if !g.Enabled() {
		return []Address{}, nil
	}
	key := strings.ToLower(q) + "|" + country + "|" + lang
	if out, ok := g.cached(key); ok {
		return out, nil
	}

	v := url.Values{"q": {q}, "limit": {"15"}}
	if lang != "" {
		v.Set("lang", lang)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, g.baseURL+"/api/?"+v.Encode(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "tingo-store/1.0")
	res, err := g.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("geocoder: %w", err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("geocoder: status %d", res.StatusCode)
	}
	var body photonResponse
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&body); err != nil {
		return nil, fmt.Errorf("geocoder: decode: %w", err)
	}

	out := make([]Address, 0, maxResult)
	seen := map[string]bool{}
	for _, f := range body.Features {
		a, ok := f.toAddress()
		if !ok || (country != "" && a.CountryCode != country) || seen[a.Formatted] {
			continue
		}
		seen[a.Formatted] = true
		out = append(out, a)
		if len(out) == maxResult {
			break
		}
	}
	g.store(key, out)
	return out, nil
}

func (g *Geocoder) cached(key string) ([]Address, bool) {
	g.mu.Lock()
	defer g.mu.Unlock()
	e, ok := g.cache[key]
	if !ok || g.now().Sub(e.at) > cacheTTL {
		return nil, false
	}
	return e.out, true
}

func (g *Geocoder) store(key string, out []Address) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if len(g.cache) >= cacheMax {
		// shortcut: drops the whole cache when full; use an LRU if hit rates matter.
		g.cache = map[string]cacheEntry{}
	}
	g.cache[key] = cacheEntry{at: g.now(), out: out}
}

type photonResponse struct {
	Features []photonFeature `json:"features"`
}

type photonFeature struct {
	Geometry struct {
		Coordinates []float64 `json:"coordinates"` // [lng, lat]
	} `json:"geometry"`
	Properties struct {
		OSMType     string `json:"osm_type"`
		OSMID       int64  `json:"osm_id"`
		Name        string `json:"name"`
		HouseNumber string `json:"housenumber"`
		Street      string `json:"street"`
		District    string `json:"district"`
		Locality    string `json:"locality"`
		City        string `json:"city"`
		County      string `json:"county"`
		State       string `json:"state"`
		Postcode    string `json:"postcode"`
		CountryCode string `json:"countrycode"`
	} `json:"properties"`
}

// toAddress maps a Photon feature; features without a street-level line or a
// city/country are skipped.
func (f photonFeature) toAddress() (Address, bool) {
	p := f.Properties
	line1 := strings.TrimSpace(p.HouseNumber + " " + p.Street)
	if p.Street == "" {
		line1 = p.Name // a named place without a street (village, landmark)
	}
	city := p.City
	if city == "" {
		city = p.County
	}
	locality := p.District
	if locality == "" {
		locality = p.Locality
	}
	if locality == city {
		locality = ""
	}
	a := Address{
		Line1: line1, DependentLocality: locality, City: city, State: p.State, PostalCode: p.Postcode,
		CountryCode: p.CountryCode, Provider: ProviderPhoton,
	}
	if p.OSMType != "" && p.OSMID != 0 {
		a.PlaceID = fmt.Sprintf("osm:%s%d", p.OSMType, p.OSMID)
	}
	if c := f.Geometry.Coordinates; len(c) == 2 {
		lng, lat := c[0], c[1]
		a.Lat, a.Lng = &lat, &lng
	}
	a.Normalize()
	if a.Line1 == "" || a.City == "" || !ValidCountry(a.CountryCode) {
		return Address{}, false
	}
	return a, true
}
