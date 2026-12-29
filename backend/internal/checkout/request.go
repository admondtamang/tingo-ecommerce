package checkout

import (
	"maps"
	"regexp"
	"unicode/utf8"

	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
)

// Request is the body of POST /store/checkout (CheckoutRequest in web/lib/types.ts).
// Contact, addresses, note and delivery method come from the cart.
type Request struct {
	// ExpectedTotal is the total the customer saw; a different server total is a 409 total_changed.
	ExpectedTotal *int64 `json:"expected_total"`
	// ExpectedCurrency (optional) is the currency of that total: the same number can mean another amount after a vendor's switch.
	ExpectedCurrency *string     `json:"expected_currency"`
	Site             string      `json:"-"` // origin the order is placed from ("" if none was sent); set by the handler
	AllowOrder       func() bool `json:"-"` // /v1: false when this visitor placed too many orders; nil: no limit
}

const (
	maxEmail = 254
	maxName  = 120
	maxNote  = 500
)

var (
	emailRe = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)
	phoneRe = regexp.MustCompile(`^\+?[\d\s()-]{7,}$`)
)

// validateCustomer returns per-field messages for the cart's customer
// details and delivery area, or nil when they are complete. Keys match the
// checkout form: contact, email, phone, name, address.<field>, billing.name,
// billing.<field>, delivery_area, note.
func validateCustomer(view cart.Cart) map[string]string {
	c := view.Customer
	f := map[string]string{}
	if c.Email == "" && c.Phone == "" {
		f["contact"] = "Enter an email address or a phone number."
	}
	if c.Email != "" && (len(c.Email) > maxEmail || !emailRe.MatchString(c.Email)) {
		f["email"] = "Enter a valid email address."
	}
	if c.Phone != "" && !phoneRe.MatchString(c.Phone) {
		f["phone"] = "Enter a valid phone number."
	}
	nameProblem(f, "name", c.Name, "Enter your full name.")
	if c.Address == nil {
		f["address.line1"] = "Enter the street address."
	} else {
		maps.Copy(f, c.Address.Validate("address."))
	}
	if b := c.Billing; b != nil {
		nameProblem(f, "billing.name", b.Name, "Enter the billing name.")
		maps.Copy(f, b.Address.Validate("billing."))
	}
	if view.NeedsArea() {
		f["delivery_area"] = cart.ChooseArea
	}
	if utf8.RuneCountInString(c.Note) > maxNote {
		f["note"] = "Keep the note under 500 characters."
	}
	if len(f) == 0 {
		return nil
	}
	return f
}

func nameProblem(f map[string]string, key, val, missing string) {
	switch {
	case val == "":
		f[key] = missing
	case utf8.RuneCountInString(val) > maxName:
		f[key] = "This is too long."
	}
}

// billing is what the order stores: the billing details given, or the
// shipping name and address when billing is the same.
func billing(c cart.Customer) cart.Billing {
	if c.Billing != nil {
		return *c.Billing
	}
	return cart.Billing{Name: c.Name, Address: *c.Address}
}

func optional(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
