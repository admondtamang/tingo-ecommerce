package shipping

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/config"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// CarrierUPS is shipping_carriers.carrier and vendor_orders.tracking_carrier.
// Another delivery company is another value with its own client and credentials.
const CarrierUPS = "ups"

// UPSCredentials is what a super admin enters for UPS; stored encrypted as JSON.
type UPSCredentials struct {
	ClientID      string `json:"client_id"`
	ClientSecret  string `json:"client_secret"`
	AccountNumber string `json:"account_number"`
}

// Carriers gives the client for the credentials saved in shipping_carriers. It
// follows a change at once and keeps the client (with its sign-in token) while
// nothing changed. A nil *Carriers means no carrier is set up.
type Carriers struct {
	aead    cipher.AEAD // nil: no SETTINGS_KEY
	baseURL string      // UPS_BASE_URL, tests only
	log     *slog.Logger

	mu    sync.Mutex
	saved db.ShippingCarrier // what ups was built from
	ups   *UPS
}

// ErrNoSettingsKey: the server has no SETTINGS_KEY, so credentials can't be saved or read.
var ErrNoSettingsKey = errors.New("SETTINGS_KEY is not set")

func NewCarriers(cfg config.Config, log *slog.Logger) *Carriers {
	c := &Carriers{baseURL: cfg.UPSBaseURL, log: log}
	key, err := cfg.SettingsKeyBytes()
	if err == nil && key != nil {
		var block cipher.Block
		if block, err = aes.NewCipher(key); err == nil {
			c.aead, err = cipher.NewGCMWithRandomNonce(block)
		}
	}
	if err != nil { // config.Validate refuses a bad key at startup
		log.Error("settings key", "err", err)
	}
	return c
}

// CanSave reports whether the server can encrypt credentials.
func (c *Carriers) CanSave() bool { return c.aead != nil }

// Seal encrypts credentials for shipping_carriers.
func (c *Carriers) Seal(cr UPSCredentials) ([]byte, error) {
	if c.aead == nil {
		return nil, ErrNoSettingsKey
	}
	raw, err := json.Marshal(cr)
	if err != nil {
		return nil, fmt.Errorf("encode credentials: %w", err)
	}
	return c.aead.Seal(nil, nil, raw, nil), nil
}

// Open decrypts saved credentials.
func (c *Carriers) Open(row db.ShippingCarrier) (UPSCredentials, error) {
	var cr UPSCredentials
	if c.aead == nil {
		return cr, ErrNoSettingsKey
	}
	raw, err := c.aead.Open(nil, nil, row.Credentials, nil)
	if err != nil {
		return cr, errors.New("the saved credentials don't open with this SETTINGS_KEY")
	}
	if err := json.Unmarshal(raw, &cr); err != nil {
		return cr, fmt.Errorf("decode credentials: %w", err)
	}
	return cr, nil
}

// NewUPS builds a client for credentials that may not be saved yet.
func (c *Carriers) NewUPS(cr UPSCredentials, env string) *UPS {
	return NewUPS(cr.ClientID, cr.ClientSecret, cr.AccountNumber, env, c.baseURL)
}

// UPS is the client for the saved credentials, nil when UPS is off.
func (c *Carriers) UPS(ctx context.Context, q *db.Queries) (*UPS, error) {
	if c == nil {
		return nil, nil
	}
	row, err := q.GetShippingCarrier(ctx, CarrierUPS)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("shipping carrier: %w", err)
	}
	return c.upsFor(row), nil
}

func (c *Carriers) upsFor(row db.ShippingCarrier) *UPS {
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(row.Credentials) > 0 && bytes.Equal(c.saved.Credentials, row.Credentials) && c.saved.Environment == row.Environment {
		return c.ups
	}
	c.saved, c.ups = row, nil
	cr, err := c.Open(row)
	if err != nil { // logged once per change; checkout goes on without UPS
		c.log.Error("ups is off: enter the credentials again in Admin → Shipping", "err", err)
		return nil
	}
	c.ups = c.NewUPS(cr, row.Environment)
	return c.ups
}

const trackTimeout = 4 * time.Second // an order page waits this long at most

// RefreshTracking asks the carrier about the packages of one order (or one
// vendor order) whose last answer is old, and stores the answers. It never
// fails: the page shows the last known status instead. True means something was
// stored. Never call it inside a transaction.
func (c *Carriers) RefreshTracking(ctx context.Context, q *db.Queries, id uuid.UUID) bool {
	due, err := q.ClaimTracking(ctx, id)
	if err != nil {
		c.log.Error("claim tracking", "err", err)
		return false
	}
	if len(due) == 0 {
		return false
	}
	ups, err := c.UPS(ctx, q)
	if err != nil {
		c.log.Error("tracking", "err", err)
	}
	if ups == nil {
		return false
	}
	askCtx, cancel := context.WithTimeout(ctx, trackTimeout)
	defer cancel()
	stored := false
	for _, p := range due {
		if p.Carrier != CarrierUPS {
			continue
		}
		scan, err := ups.Track(askCtx, p.Number)
		if err != nil {
			c.log.Warn("ups tracking", "vendor_order", p.ID, "err", err)
			continue
		}
		raw, err := json.Marshal(scan)
		if err == nil {
			err = q.SaveTracking(ctx, db.SaveTrackingParams{ID: p.ID, Carrier: p.Carrier, Number: p.Number, Tracking: raw, Delivered: scan.Delivered})
		}
		if err != nil {
			c.log.Error("save tracking", "vendor_order", p.ID, "err", err)
			continue
		}
		stored = true
	}
	return stored
}
