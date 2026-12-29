// Package notify delivers outbox events (order and account emails).
package notify

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/auth"
	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
	"github.com/admondtamang/simple-ecommerce/backend/internal/checkout"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const (
	batchSize    = 10
	pollInterval = time.Second
	maxAttempts  = 56 // with this backoff: about 24 hours
	baseBackoff  = 5 * time.Second
	maxBackoff   = 30 * time.Minute
	markTimeout  = 5 * time.Second
)

// Run processes the outbox until ctx is cancelled: once immediately, then
// every second (sooner while there is a backlog).
func Run(ctx context.Context, d app.Deps) error {
	p := NewProcessor(d, NewSMTPMailer(d.Cfg))
	d.Log.Info("outbox worker started", "smtp", d.Cfg.SMTPHost, "port", d.Cfg.SMTPPort)
	ticker := time.NewTicker(pollInterval)
	defer ticker.Stop()
	for {
		for {
			n, err := p.ProcessBatch(ctx)
			if err != nil && ctx.Err() == nil {
				d.Log.Error("outbox: process batch", "err", err)
			}
			if err != nil || n < batchSize || ctx.Err() != nil {
				break
			}
		}
		select {
		case <-ctx.Done():
			d.Log.Info("outbox worker stopped")
			return nil
		case <-ticker.C:
		}
	}
}

// Processor claims outbox rows and delivers them with a Mailer.
type Processor struct {
	d      app.Deps
	mailer Mailer
	now    func() time.Time
}

func NewProcessor(d app.Deps, m Mailer) *Processor {
	return &Processor{d: d, mailer: m, now: time.Now}
}

// permanentError marks a failure that retrying cannot fix.
type permanentError struct{ err error }

func (e permanentError) Error() string { return e.err.Error() }
func (e permanentError) Unwrap() error { return e.err }

func permanent(format string, args ...any) error {
	return permanentError{fmt.Errorf(format, args...)}
}

// ProcessBatch claims up to batchSize due rows, handles each and records the
// outcome. It returns how many rows were claimed.
func (p *Processor) ProcessBatch(ctx context.Context) (int, error) {
	rows, err := p.d.Q.ClaimOutbox(ctx, batchSize)
	if err != nil {
		return 0, fmt.Errorf("claim outbox: %w", err)
	}
	for _, row := range rows {
		if ctx.Err() != nil {
			// Unprocessed rows become visible again when their lease expires.
			return len(rows), ctx.Err()
		}
		handleErr := p.handle(ctx, row)
		if err := p.record(ctx, row, handleErr); err != nil {
			p.d.Log.Error("outbox: record result", "id", row.ID, "err", err)
		}
	}
	return len(rows), nil
}

// record stores the result. It survives cancellation of ctx so an email that
// was already sent is not sent again after a shutdown.
func (p *Processor) record(ctx context.Context, row db.Outbox, handleErr error) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), markTimeout)
	defer cancel()
	log := p.d.Log.With("id", row.ID, "topic", row.Topic, "attempt", row.Attempts)

	if handleErr == nil {
		log.Info("outbox: delivered")
		return p.d.Q.MarkOutboxDone(ctx, row.ID)
	}
	msg := handleErr.Error()
	var perm permanentError
	if errors.As(handleErr, &perm) || row.Attempts >= maxAttempts {
		log.Error("outbox: dead", "err", handleErr)
		return p.d.Q.MarkOutboxDead(ctx, db.MarkOutboxDeadParams{ID: row.ID, LastError: &msg})
	}
	runAt := p.now().Add(backoff(row.Attempts))
	log.Warn("outbox: retry scheduled", "err", handleErr, "run_at", runAt)
	return p.d.Q.MarkOutboxRetry(ctx, db.MarkOutboxRetryParams{ID: row.ID, RunAt: runAt, LastError: &msg})
}

// backoff is the wait before the next try: min(5s·2^(attempts-1), 30m).
// attempts already counts the try that just failed (ClaimOutbox increments it),
// so the first retry waits 5s, the second 10s, and so on.
func backoff(attempts int32) time.Duration {
	d := baseBackoff
	for i := int32(1); i < attempts && d < maxBackoff; i++ {
		d *= 2
	}
	return min(d, maxBackoff)
}

func (p *Processor) handle(ctx context.Context, row db.Outbox) error {
	switch row.Topic {
	case checkout.TopicOrderConfirmation:
		var pl checkout.OrderConfirmationPayload
		if err := json.Unmarshal(row.Payload, &pl); err != nil || pl.OrderID == uuid.Nil {
			return permanent("invalid payload: %s", row.Payload)
		}
		return p.sendOrderConfirmation(ctx, pl)
	case checkout.TopicVendorNewOrder:
		var pl checkout.VendorNewOrderPayload
		if err := json.Unmarshal(row.Payload, &pl); err != nil || pl.OrderID == uuid.Nil || pl.VendorID == uuid.Nil {
			return permanent("invalid payload: %s", row.Payload)
		}
		return p.sendVendorNewOrder(ctx, pl.OrderID, pl.VendorID)
	case checkout.TopicPackageStatus:
		var pl checkout.PackageStatusPayload
		if err := json.Unmarshal(row.Payload, &pl); err != nil || pl.OrderID == uuid.Nil || pl.VendorID == uuid.Nil {
			return permanent("invalid payload: %s", row.Payload)
		}
		return p.sendPackageStatus(ctx, pl)
	case auth.TopicPasswordEmail:
		var pl auth.PasswordEmailPayload
		if err := json.Unmarshal(row.Payload, &pl); err != nil || pl.UserID == uuid.Nil ||
			(pl.Purpose != auth.PurposeReset && pl.Purpose != auth.PurposeInvite) {
			return permanent("invalid payload: %s", row.Payload)
		}
		return p.sendPasswordEmail(ctx, pl)
	default:
		return permanent("unknown topic %q", row.Topic)
	}
}

// loadOrder reads an order with its items and per-vendor split.
func (p *Processor) loadOrder(ctx context.Context, id uuid.UUID) (checkout.Order, []db.ListVendorOrdersForOrderRow, error) {
	o, err := p.d.Q.GetOrderByID(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return checkout.Order{}, nil, permanent("order %s not found", id)
	}
	if err != nil {
		return checkout.Order{}, nil, fmt.Errorf("get order: %w", err)
	}
	view, err := checkout.BuildOrder(ctx, p.d.Q, o)
	if err != nil {
		return checkout.Order{}, nil, err
	}
	vos, err := p.d.Q.ListVendorOrdersForOrder(ctx, id)
	if err != nil {
		return checkout.Order{}, nil, fmt.Errorf("list vendor orders: %w", err)
	}
	return view, vos, nil
}

func (p *Processor) sendOrderConfirmation(ctx context.Context, pl checkout.OrderConfirmationPayload) error {
	o, _, err := p.loadOrder(ctx, pl.OrderID)
	if err != nil {
		return err
	}
	if o.Email == nil || *o.Email == "" {
		return permanent("order %s has no email address", o.Number)
	}
	link, err := p.orderLink(ctx, pl.OrderID, pl.Site)
	if err != nil {
		return err
	}
	data := customerEmail{
		Number:   o.Number,
		Name:     o.CustomerName,
		Subtotal: cart.Money(o.Totals.Subtotal, o.Totals.Currency),
		Shipping: shippingLabel(o.Totals.Shipping, o.Totals.Currency),
		Method:   cart.MethodName(o.ShippingMethod, o.DeliveryArea),
		Total:    cart.Money(o.Totals.Total, o.Totals.Currency),
		Address:  addressOf(o),
		OrderURL: link,
	}
	if b := o.BillingAddress; b.Name != o.CustomerName || strings.Join(b.Lines(), "|") != strings.Join(o.ShippingAddress.Lines(), "|") {
		data.Billing = &addressLines{Name: b.Name, Lines: b.Lines()}
	}
	if o.Totals.Discount > 0 {
		data.Discount = cart.Money(o.Totals.Discount, o.Totals.Currency)
		if o.CouponCode != nil {
			data.CouponCode = *o.CouponCode
		}
	}
	itemsByVendor := map[uuid.UUID]int32{}
	for _, it := range o.Items {
		data.Items = append(data.Items, rowOf(it, o.Totals.Currency))
		itemsByVendor[it.Vendor.ID] += it.Quantity
	}
	for _, vo := range o.VendorOrders {
		data.Packages = append(data.Packages, packageRow{
			Vendor: vo.Vendor.Name, Items: itemsByVendor[vo.Vendor.ID], Shipping: shippingLabel(vo.Shipping, o.Totals.Currency), Total: cart.Money(vo.Total, o.Totals.Currency),
		})
	}
	html, text, err := render(customerHTML, customerText, data)
	if err != nil {
		return permanentError{err}
	}
	return p.mailer.Send(ctx, Message{
		To:      *o.Email,
		Subject: fmt.Sprintf("Your TINGO order %s is confirmed", o.Number),
		Text:    text,
		HTML:    html,
	})
}

func (p *Processor) sendVendorNewOrder(ctx context.Context, orderID, vendorID uuid.UUID) error {
	o, vos, err := p.loadOrder(ctx, orderID)
	if err != nil {
		return err
	}
	var vo *db.ListVendorOrdersForOrderRow
	for i := range vos {
		if vos[i].VendorID == vendorID {
			vo = &vos[i]
		}
	}
	if vo == nil {
		return permanent("order %s has no package for vendor %s", o.Number, vendorID)
	}
	if vo.VendorEmail == nil || strings.TrimSpace(*vo.VendorEmail) == "" {
		return permanent("vendor %s has no notification email", vo.VendorName)
	}
	data := vendorEmail{
		Number:   o.Number,
		Vendor:   vo.VendorName,
		Subtotal: cart.Money(vo.SubtotalCents, o.Totals.Currency),
		Method:   cart.MethodName(o.ShippingMethod, o.DeliveryArea),
		Shipping: shippingLabel(vo.ShippingCents, o.Totals.Currency),
		Total:    cart.Money(vo.TotalCents, o.Totals.Currency),
		Customer: o.CustomerName,
		Address:  addressOf(o),
		Note:     o.Note,
	}
	if vo.DiscountCents > 0 {
		data.Discount = cart.Money(vo.DiscountCents, o.Totals.Currency)
	}
	if o.Email != nil {
		data.Email = *o.Email
	}
	if o.Phone != nil {
		data.Phone = *o.Phone
	}
	for _, it := range o.Items {
		if it.Vendor.ID == vendorID {
			data.Items = append(data.Items, rowOf(it, o.Totals.Currency))
		}
	}
	html, text, err := render(vendorHTML, vendorText, data)
	if err != nil {
		return permanentError{err}
	}
	return p.mailer.Send(ctx, Message{
		To:      *vo.VendorEmail,
		Subject: fmt.Sprintf("New Cash on Delivery order %s — %s", o.Number, vo.VendorName),
		Text:    text,
		HTML:    html,
	})
}

// sendPackageStatus tells the shopper that one vendor's package is on its way
// or was cancelled.
func (p *Processor) sendPackageStatus(ctx context.Context, pl checkout.PackageStatusPayload) error {
	row, err := p.d.Q.GetOrderByID(ctx, pl.OrderID)
	if errors.Is(err, pgx.ErrNoRows) {
		return permanent("order %s not found", pl.OrderID)
	}
	if err != nil {
		return fmt.Errorf("get order: %w", err)
	}
	o, err := checkout.BuildOrder(ctx, p.d.Q, row)
	if err != nil {
		return err
	}
	if o.Email == nil || *o.Email == "" {
		return permanent("order %s has no email address", o.Number)
	}
	link, err := p.orderLink(ctx, row.ID, row.Site)
	if err != nil {
		return err
	}
	data := packageEmail{Number: o.Number, Name: o.CustomerName, Address: addressOf(o), OrderURL: link}
	found := false
	for _, vo := range o.VendorOrders {
		if vo.Vendor.ID != pl.VendorID {
			data.OthersComing = data.OthersComing || vo.Status != "cancelled"
			continue
		}
		if vo.Status != pl.Status {
			return permanent(checkout.EmailSuperseded)
		}
		found = true
		data.Vendor, data.Total = vo.Vendor.Name, cart.Money(vo.Total, o.Totals.Currency)
		if vo.Tracking != nil {
			data.TrackingNumber, data.TrackingURL = vo.Tracking.Number, vo.Tracking.URL
		}
	}
	if !found {
		return permanent("order %s has no package for vendor %s", o.Number, pl.VendorID)
	}
	for _, it := range o.Items {
		if it.Vendor.ID == pl.VendorID {
			data.Items = append(data.Items, rowOf(it, o.Totals.Currency))
		}
	}
	news := "is on its way"
	if data.Cancelled = pl.Status == "cancelled"; data.Cancelled {
		news = "was cancelled"
	}
	html, text, err := render(packageHTML, packageText, data)
	if err != nil {
		return permanentError{err}
	}
	return p.mailer.Send(ctx, Message{
		To:      *o.Email,
		Subject: fmt.Sprintf("Your package from %s %s (%s)", data.Vendor, news, o.Number),
		Text:    text,
		HTML:    html,
	})
}

func rowOf(it checkout.OrderItem, currency string) itemRow {
	variant := it.Size
	if it.Color != "" {
		variant = it.Color + " · " + it.Size
	}
	return itemRow{
		Title: it.Title, Variant: variant, Quantity: it.Quantity,
		UnitPrice: cart.Money(it.UnitPrice, currency), LineTotal: cart.Money(it.LineTotal, currency),
	}
}

func addressOf(o checkout.Order) addressLines {
	return addressLines{Name: o.CustomerName, Lines: o.ShippingAddress.Lines()}
}

func shippingLabel(cents int64, currency string) string {
	if cents == 0 {
		return "Free"
	}
	return cart.Money(cents, currency)
}

// sendPasswordEmail creates the one-time link now (no usable secret waits in
// the outbox) and mails it. A retry makes a new link; earlier ones expire.
// An invite to an account that already has a password links to sign-in.
func (p *Processor) sendPasswordEmail(ctx context.Context, pl auth.PasswordEmailPayload) error {
	u, err := p.d.Q.GetUserByID(ctx, pl.UserID)
	if errors.Is(err, pgx.ErrNoRows) {
		return permanent("user %s not found", pl.UserID)
	}
	if err != nil {
		return fmt.Errorf("get user: %w", err)
	}
	base := strings.TrimRight(p.d.Cfg.StoreURL, "/")
	data := passwordEmail{Name: u.Name, Invite: pl.Purpose == auth.PurposeInvite, OrgName: pl.OrgName, SignIn: base + "/admin/login"}
	subject := "Reset your TINGO password"
	if data.Invite {
		subject = fmt.Sprintf("You've been added to %s on TINGO", pl.OrgName)
	}
	if !data.Invite || u.PasswordHash == nil {
		raw, err := auth.NewPasswordLink(ctx, p.d.Q, u.ID, pl.Purpose, p.now())
		if err != nil {
			return err
		}
		data.Link = base + "/reset-password?token=" + url.QueryEscape(raw)
		data.Expires = "1 hour"
		if data.Invite {
			data.Expires = "7 days"
		}
	}
	html, text, err := render(passwordHTML, passwordText, data)
	if err != nil {
		return permanentError{err}
	}
	return p.mailer.Send(ctx, Message{To: u.Email, Subject: subject, Text: text, HTML: html})
}

// orderLink is where the customer can open an order: on the site it was placed
// on ("" = STORE_URL), or on another website's own order page. "" when that
// one has none: TINGO can't open the order without its key.
func (p *Processor) orderLink(ctx context.Context, id uuid.UUID, site string) (string, error) {
	o, err := p.d.Q.GetOrderByID(ctx, id)
	if err != nil {
		return "", fmt.Errorf("get order: %w", err)
	}
	if !o.ApiClientID.Valid {
		return orderURL(cmp.Or(site, p.d.Cfg.StoreURL), o.Number), nil
	}
	cl, err := p.d.Q.GetApiClient(ctx, o.ApiClientID.UUID)
	if err != nil {
		return "", fmt.Errorf("get api client: %w", err)
	}
	return strings.ReplaceAll(cl.OrderUrl, "{number}", o.Number), nil
}

func orderURL(base, number string) string {
	if base == "" {
		return ""
	}
	return strings.TrimRight(base, "/") + "/orders/" + url.PathEscape(number)
}
