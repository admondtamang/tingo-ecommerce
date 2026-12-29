package notify

import (
	"bytes"
	"fmt"
	htmltemplate "html/template"
	texttemplate "text/template"
)

// Email bodies. HTML uses html/template (contextual escaping of every value,
// customer-supplied text included); the text part uses text/template.

type itemRow struct {
	Title     string
	Variant   string // "Cobalt · M"
	Quantity  int32
	UnitPrice string
	LineTotal string
}

type packageRow struct {
	Vendor   string
	Items    int32
	Shipping string
	Total    string
}

type addressLines struct {
	Name  string
	Lines []string
}

type customerEmail struct {
	Number     string
	Name       string
	Items      []itemRow
	Subtotal   string
	Discount   string // "" when no discount
	CouponCode string
	Shipping   string
	Method     string // how it travels: "UPS Ground" or "Cash on delivery courier"
	Total      string
	Address    addressLines
	Billing    *addressLines // nil when the same as shipping
	Packages   []packageRow
	OrderURL   string
}

type vendorEmail struct {
	Number   string
	Vendor   string
	Items    []itemRow
	Subtotal string
	Discount string // vendor's share of the coupon; "" when none
	Method   string
	Shipping string // vendor's share of shipping
	Total    string
	Customer string
	Email    string
	Phone    string
	Address  addressLines
	Note     string
}

const htmlLayout = `
{{define "start"}}<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:0;background:#F4F6FB;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#111827;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6FB;padding:24px 0;"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#FFFFFF;border-radius:8px;overflow:hidden;border:1px solid #E5E7EB;">
<tr><td style="background:#0037B0;padding:20px 28px;color:#FFFFFF;font-size:20px;font-weight:700;letter-spacing:2px;">TINGO</td></tr>
<tr><td style="padding:28px;">{{end}}

{{define "end"}}</td></tr>
<tr><td style="padding:16px 28px;background:#F9FAFB;color:#6B7280;font-size:12px;border-top:1px solid #E5E7EB;">TINGO · Cash on Delivery marketplace</td></tr>
</table></td></tr></table></body></html>{{end}}

{{define "items"}}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;">
{{range .}}<tr>
<td style="padding:10px 0;border-bottom:1px solid #E5E7EB;"><div style="font-weight:600;">{{.Title}}</div><div style="color:#6B7280;font-size:13px;">{{.Variant}} · Qty {{.Quantity}} × {{.UnitPrice}}</div></td>
<td align="right" style="padding:10px 0;border-bottom:1px solid #E5E7EB;white-space:nowrap;">{{.LineTotal}}</td>
</tr>{{end}}
</table>{{end}}

{{define "row"}}<tr><td style="padding:4px 0;color:#4B5563;">{{index . 0}}</td><td align="right" style="padding:4px 0;">{{index . 1}}</td></tr>{{end}}

{{define "address"}}<div style="font-size:14px;line-height:1.5;">{{.Name}}{{range .Lines}}<br>{{.}}{{end}}</div>{{end}}

{{define "h2"}}<h2 style="margin:24px 0 8px;font-size:13px;text-transform:uppercase;letter-spacing:1px;color:#0037B0;">{{.}}</h2>{{end}}
`

var customerHTML = newHTML("customer", `{{template "start"}}
<h1 style="margin:0 0 8px;font-size:22px;">Thanks, {{.Name}}! Your order is confirmed.</h1>
<p style="margin:0 0 20px;color:#4B5563;font-size:15px;">Order <strong style="color:#0037B0;">{{.Number}}</strong></p>
<div style="background:#EEF2FF;border-left:4px solid #0037B0;padding:14px 16px;font-size:16px;margin-bottom:8px;">Pay <strong>{{.Total}}</strong> in cash on delivery.</div>
{{template "h2" "Items"}}
{{template "items" .Items}}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;margin-top:12px;">
{{template "row" (pair "Subtotal" .Subtotal)}}
{{if .Discount}}{{template "row" (pair (print "Discount (" .CouponCode ")") (print "−" .Discount))}}{{end}}
{{template "row" (pair (print "Shipping (" .Method ")") .Shipping)}}
<tr><td style="padding:8px 0;font-weight:700;border-top:1px solid #E5E7EB;">Total due on delivery</td><td align="right" style="padding:8px 0;font-weight:700;border-top:1px solid #E5E7EB;color:#0037B0;">{{.Total}}</td></tr>
</table>
{{template "h2" "Shipping to"}}
{{template "address" .Address}}
{{if .Billing}}{{template "h2" "Billing"}}
{{template "address" .Billing}}{{end}}
{{template "h2" "Packages"}}
<p style="margin:0 0 8px;font-size:13px;color:#6B7280;">Your order ships in {{len .Packages}} package{{if ne (len .Packages) 1}}s{{end}}; pay each courier on arrival.</p>
<ul style="margin:0;padding-left:18px;font-size:14px;line-height:1.6;">
{{range .Packages}}<li>{{.Vendor}}: {{.Items}} item{{if ne .Items 1}}s{{end}}, shipping {{.Shipping}}, pay {{.Total}}</li>{{end}}
</ul>
{{if .OrderURL}}<p style="margin:28px 0 0;"><a href="{{.OrderURL}}" style="display:inline-block;background:#0037B0;color:#FFFFFF;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:600;">View your order</a></p>{{end}}
{{template "end"}}`)

var vendorHTML = newHTML("vendor", `{{template "start"}}
<h1 style="margin:0 0 8px;font-size:22px;">New Cash on Delivery order</h1>
<p style="margin:0 0 20px;color:#4B5563;font-size:15px;">Order <strong style="color:#0037B0;">{{.Number}}</strong> for {{.Vendor}}</p>
<div style="background:#EEF2FF;border-left:4px solid #0037B0;padding:14px 16px;font-size:16px;">Collect <strong>{{.Total}}</strong> in cash on delivery.</div>
{{template "h2" "Items to ship"}}
{{template "items" .Items}}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;margin-top:12px;">
{{template "row" (pair "Subtotal" .Subtotal)}}
{{if .Discount}}{{template "row" (pair "Coupon share" (print "−" .Discount))}}{{end}}
{{template "row" (pair (print "Shipping (" .Method ")") .Shipping)}}
<tr><td style="padding:8px 0;font-weight:700;border-top:1px solid #E5E7EB;">Your total to collect</td><td align="right" style="padding:8px 0;font-weight:700;border-top:1px solid #E5E7EB;color:#0037B0;">{{.Total}}</td></tr>
</table>
{{template "h2" "Customer"}}
<div style="font-size:14px;line-height:1.5;">{{.Customer}}{{if .Email}}<br>{{.Email}}{{end}}{{if .Phone}}<br>{{.Phone}}{{end}}</div>
{{template "h2" "Ship to"}}
{{template "address" .Address}}
{{if .Note}}{{template "h2" "Note from the customer"}}<div style="font-size:14px;line-height:1.5;background:#F9FAFB;padding:12px;border-radius:6px;white-space:pre-wrap;">{{.Note}}</div>{{end}}
{{template "end"}}`)

var customerText = texttemplate.Must(texttemplate.New("customer").Parse(`Thanks, {{.Name}}! Your TINGO order {{.Number}} is confirmed.

Pay {{.Total}} in cash on delivery.

Items
{{range .Items}}- {{.Title}} ({{.Variant}}) x{{.Quantity}}  {{.LineTotal}}
{{end}}
Subtotal: {{.Subtotal}}
{{if .Discount}}Discount ({{.CouponCode}}): -{{.Discount}}
{{end}}Shipping ({{.Method}}): {{.Shipping}}
Total due on delivery: {{.Total}}

Shipping to
{{.Address.Name}}
{{range .Address.Lines}}{{.}}
{{end}}{{if .Billing}}
Billing
{{.Billing.Name}}
{{range .Billing.Lines}}{{.}}
{{end}}{{end}}
Packages
{{range .Packages}}- {{.Vendor}}: {{.Items}} item(s), shipping {{.Shipping}}, pay {{.Total}}
{{end}}{{if .OrderURL}}
View your order: {{.OrderURL}}
{{end}}`))

var vendorText = texttemplate.Must(texttemplate.New("vendor").Parse(`New Cash on Delivery order {{.Number}} for {{.Vendor}}

Collect {{.Total}} in cash on delivery.

Items to ship
{{range .Items}}- {{.Title}} ({{.Variant}}) x{{.Quantity}}  {{.LineTotal}}
{{end}}
Subtotal: {{.Subtotal}}
{{if .Discount}}Coupon share: -{{.Discount}}
{{end}}Shipping ({{.Method}}): {{.Shipping}}
Your total to collect: {{.Total}}

Customer
{{.Customer}}
{{if .Email}}{{.Email}}
{{end}}{{if .Phone}}{{.Phone}}
{{end}}
Ship to
{{.Address.Name}}
{{range .Address.Lines}}{{.}}
{{end}}{{if .Note}}
Note from the customer
{{.Note}}
{{end}}`))

// packageEmail: one vendor's package is on its way, or was cancelled.
type packageEmail struct {
	Cancelled      bool
	Number         string
	Name           string
	Vendor         string
	Items          []itemRow
	Total          string // cash to have ready
	TrackingNumber string // "" = none
	TrackingURL    string
	Address        addressLines
	OthersComing   bool // the order has other packages that are not cancelled
	OrderURL       string
}

var packageHTML = newHTML("package", `{{template "start"}}
<h1 style="margin:0 0 8px;font-size:22px;">Your package from {{.Vendor}} {{if .Cancelled}}was cancelled{{else}}is on its way{{end}}</h1>
<p style="margin:0 0 20px;color:#4B5563;font-size:15px;">Hi {{.Name}}, this is about order <strong style="color:#0037B0;">{{.Number}}</strong>.</p>
<div style="background:#EEF2FF;border-left:4px solid #0037B0;padding:14px 16px;font-size:16px;margin-bottom:8px;">{{if .Cancelled}}It won't be delivered and there is nothing to pay for it.{{else}}Please have <strong>{{.Total}}</strong> ready in cash for the courier.{{end}}</div>
{{if .OthersComing}}<p style="margin:12px 0 0;color:#4B5563;font-size:14px;">{{if .Cancelled}}The other packages in your order are not affected.{{else}}The other packages in your order come separately; pay each courier on arrival.{{end}}</p>{{end}}
{{if and .TrackingNumber (not .Cancelled)}}{{template "h2" "Tracking"}}
<p style="margin:0;font-size:14px;"><a href="{{.TrackingURL}}" style="color:#0037B0;">{{.TrackingNumber}}</a></p>{{end}}
{{template "h2" "Items"}}
{{template "items" .Items}}
{{if not .Cancelled}}{{template "h2" "Delivery to"}}
{{template "address" .Address}}{{end}}
{{if .OrderURL}}<p style="margin:28px 0 0;"><a href="{{.OrderURL}}" style="display:inline-block;background:#0037B0;color:#FFFFFF;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:600;">View your order</a></p>{{end}}
{{template "end"}}`)

var packageText = texttemplate.Must(texttemplate.New("package").Parse(`Your package from {{.Vendor}} {{if .Cancelled}}was cancelled{{else}}is on its way{{end}}.

Hi {{.Name}}, this is about order {{.Number}}.

{{if .Cancelled}}It won't be delivered and there is nothing to pay for it.{{else}}Please have {{.Total}} ready in cash for the courier.{{end}}
{{if .OthersComing}}{{if .Cancelled}}The other packages in your order are not affected.{{else}}The other packages in your order come separately; pay each courier on arrival.{{end}}
{{end}}{{if and .TrackingNumber (not .Cancelled)}}
Tracking: {{.TrackingNumber}}
{{.TrackingURL}}
{{end}}
Items
{{range .Items}}- {{.Title}} ({{.Variant}}) x{{.Quantity}}  {{.LineTotal}}
{{end}}{{if not .Cancelled}}
Delivery to
{{.Address.Name}}
{{range .Address.Lines}}{{.}}
{{end}}{{end}}{{if .OrderURL}}
View your order: {{.OrderURL}}
{{end}}`))

// newHTML parses an email body together with the shared layout.
func newHTML(name, body string) *htmltemplate.Template {
	funcs := htmltemplate.FuncMap{
		// pair builds the [label, value] argument of the "row" template.
		"pair": func(a, b string) [2]string { return [2]string{a, b} },
	}
	layout := htmltemplate.Must(htmltemplate.New("layout").Funcs(funcs).Parse(htmlLayout))
	return htmltemplate.Must(layout.New(name).Parse(body))
}

func render(h *htmltemplate.Template, t *texttemplate.Template, data any) (html, text string, err error) {
	var hb, tb bytes.Buffer
	if err := h.Execute(&hb, data); err != nil {
		return "", "", fmt.Errorf("render html: %w", err)
	}
	if err := t.Execute(&tb, data); err != nil {
		return "", "", fmt.Errorf("render text: %w", err)
	}
	return hb.String(), tb.String(), nil
}

// passwordEmail: a forgot-password link, or an invitation to an organization
// (with a link to set a password when the account has none yet).
type passwordEmail struct {
	Name    string
	Invite  bool
	OrgName string
	Link    string // set-password link; "" for an invite to an account that has a password
	SignIn  string // sign-in page, for invites without a link
	Expires string // "1 hour", "7 days"
}

var passwordHTML = newHTML("password", `{{template "start"}}
{{if .Invite}}<h1 style="margin:0 0 8px;font-size:22px;">You've been added to {{.OrgName}}</h1>
<p style="margin:0 0 20px;color:#4B5563;font-size:15px;">{{if .Name}}Hi {{.Name}}, you{{else}}You{{end}} can now manage {{.OrgName}}'s orders and products in TINGO Admin.</p>
{{else}}<h1 style="margin:0 0 8px;font-size:22px;">Reset your password</h1>
<p style="margin:0 0 20px;color:#4B5563;font-size:15px;">Someone (hopefully you) asked to reset the password of your TINGO account.</p>{{end}}
{{if .Link}}<p style="margin:0 0 12px;"><a href="{{.Link}}" style="display:inline-block;background:#0037B0;color:#FFFFFF;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:600;">{{if .Invite}}Set your password{{else}}Choose a new password{{end}}</a></p>
<p style="margin:0;color:#6B7280;font-size:13px;">The link works once and expires in {{.Expires}}.{{if not .Invite}} If you didn't ask for this, ignore this email; your password stays the same.{{end}}</p>
{{else}}<p style="margin:0;"><a href="{{.SignIn}}" style="display:inline-block;background:#0037B0;color:#FFFFFF;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:600;">Sign in</a></p>{{end}}
{{template "end"}}`)

var passwordText = texttemplate.Must(texttemplate.New("password").Parse(`{{if .Invite}}You've been added to {{.OrgName}} on TINGO.

You can now manage its orders and products in TINGO Admin.
{{else}}Reset your TINGO password

Someone (hopefully you) asked to reset the password of your TINGO account.
{{end}}
{{if .Link}}{{if .Invite}}Set your password{{else}}Choose a new password{{end}}: {{.Link}}

The link works once and expires in {{.Expires}}.{{if not .Invite}} If you didn't ask for this, ignore this email; your password stays the same.{{end}}
{{else}}Sign in: {{.SignIn}}
{{end}}`))
