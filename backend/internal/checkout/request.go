package checkout

import (
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
)

// Request is the body of POST /store/checkout (CheckoutRequest in web/lib/types.ts).
type Request struct {
	Email   string       `json:"email"`
	Phone   string       `json:"phone"`
	Name    string       `json:"name"`
	Address cart.Address `json:"address"`
	// Billing is nil when billing is the same as shipping (the default).
	Billing       *Billing `json:"billing"`
	Note          string   `json:"note"`
	PaymentMethod string   `json:"payment_method"`
}

// Billing is who pays and where (orders.billing_address).
type Billing struct {
	Name       string `json:"name"`
	Line1      string `json:"line1"`
	City       string `json:"city"`
	PostalCode string `json:"postal_code"`
}

// billing is what the order stores: the billing details given, or the
// shipping name and address when billing is the same.
func (r *Request) billing() Billing {
	if r.Billing != nil {
		return *r.Billing
	}
	return Billing{Name: r.Name, Line1: r.Address.Line1, City: r.Address.City, PostalCode: r.Address.PostalCode}
}

const (
	maxNote       = 500
	maxEmail      = 254
	maxName       = 120
	maxLine1      = 200
	maxCity       = 100
	maxPostalCode = 20
)

var (
	emailRe = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)
	phoneRe = regexp.MustCompile(`^\+?[\d\s()-]{7,}$`)
)

// normalize trims every free-text field in place.
func (r *Request) normalize() {
	r.Email = strings.TrimSpace(r.Email)
	r.Phone = strings.TrimSpace(r.Phone)
	r.Name = strings.TrimSpace(r.Name)
	r.Address.Line1 = strings.TrimSpace(r.Address.Line1)
	r.Address.City = strings.TrimSpace(r.Address.City)
	r.Address.PostalCode = strings.TrimSpace(r.Address.PostalCode)
	if b := r.Billing; b != nil {
		b.Name = strings.TrimSpace(b.Name)
		b.Line1 = strings.TrimSpace(b.Line1)
		b.City = strings.TrimSpace(b.City)
		b.PostalCode = strings.TrimSpace(b.PostalCode)
	}
	r.Note = strings.TrimSpace(r.Note)
	r.PaymentMethod = strings.TrimSpace(r.PaymentMethod)
}

// validate returns per-field messages, or nil when the request is valid.
// Field keys are flat and match the checkout form: contact, email, phone,
// name, line1, city, postal_code, billing_name, billing_line1, billing_city,
// billing_postal_code, note, payment_method.
func (r *Request) validate() map[string]string {
	f := map[string]string{}
	if r.Email == "" && r.Phone == "" {
		f["contact"] = "Enter an email address or a phone number."
	}
	if r.Email != "" && (len(r.Email) > maxEmail || !emailRe.MatchString(r.Email)) {
		f["email"] = "Enter a valid email address."
	}
	if r.Phone != "" && !phoneRe.MatchString(r.Phone) {
		f["phone"] = "Enter a valid phone number."
	}
	required := []struct {
		key, val, msg string
		max           int
	}{
		{"name", r.Name, "Enter your full name.", maxName},
		{"line1", r.Address.Line1, "Enter a street address.", maxLine1},
		{"city", r.Address.City, "Enter a city.", maxCity},
		{"postal_code", r.Address.PostalCode, "Enter a postal code.", maxPostalCode},
	}
	if b := r.Billing; b != nil {
		required = append(required, []struct {
			key, val, msg string
			max           int
		}{
			{"billing_name", b.Name, "Enter the billing name.", maxName},
			{"billing_line1", b.Line1, "Enter a billing street address.", maxLine1},
			{"billing_city", b.City, "Enter a billing city.", maxCity},
			{"billing_postal_code", b.PostalCode, "Enter a billing postal code.", maxPostalCode},
		}...)
	}
	for _, x := range required {
		switch {
		case x.val == "":
			f[x.key] = x.msg
		case utf8.RuneCountInString(x.val) > x.max:
			f[x.key] = "This is too long."
		}
	}
	if utf8.RuneCountInString(r.Note) > maxNote {
		f["note"] = "Keep the note under 500 characters."
	}
	if r.PaymentMethod != "cod" {
		f["payment_method"] = "Cash on Delivery is the only payment method."
	}
	if len(f) == 0 {
		return nil
	}
	return f
}

func optional(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
