package checkout

import (
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
)

// Request is the body of POST /store/checkout (CheckoutRequest in web/lib/types.ts).
type Request struct {
	Email         string       `json:"email"`
	Phone         string       `json:"phone"`
	Name          string       `json:"name"`
	Address       cart.Address `json:"address"`
	Note          string       `json:"note"`
	PaymentMethod string       `json:"payment_method"`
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
	r.Note = strings.TrimSpace(r.Note)
	r.PaymentMethod = strings.TrimSpace(r.PaymentMethod)
}

// validate returns per-field messages, or nil when the request is valid.
// Field keys are flat and match the checkout form: contact, email, phone,
// name, line1, city, postal_code, note, payment_method.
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
