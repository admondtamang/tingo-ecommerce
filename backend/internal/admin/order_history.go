package admin

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/admondtamang/simple-ecommerce/backend/internal/checkout"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/labstack/echo/v4"
)

// Kinds of order_events rows.
const (
	eventStatus   = "status"
	eventTracking = "tracking"
	eventNote     = "note"
)

const maxNoteLen = 1000

// addEvent records what the signed-in user did to a package. q is the
// transaction of the change itself, so neither exists without the other.
func addEvent(c echo.Context, q *db.Queries, vendorOrderID uuid.UUID, kind, was, value string) error {
	u := currentUser(c)
	if err := q.InsertOrderEvent(c.Request().Context(), db.InsertOrderEventParams{
		VendorOrderID: vendorOrderID, Kind: kind, Was: was, Value: value,
		ActorID: uuid.NullUUID{UUID: u.ID, Valid: true}, ActorName: cmp.Or(u.Name, u.Email), ByAdmin: u.IsSuperAdmin,
	}); err != nil {
		return fmt.Errorf("insert order event: %w", err)
	}
	return nil
}

// TimelineEntry is one line of a package's history (web/lib/types.ts
// TimelineEntry says which fields each kind has).
type TimelineEntry struct {
	Kind   string    `json:"kind"` // placed | status | tracking | note | email
	At     time.Time `json:"at"`
	By     string    `json:"by,omitempty"`
	From   string    `json:"from,omitempty"`
	To     string    `json:"to,omitempty"`
	Text   string    `json:"text,omitempty"`
	ID     int64     `json:"id,omitempty"`     // email: for "send again"
	Email  string    `json:"email,omitempty"`  // outbox topic without "email."
	Status string    `json:"status,omitempty"` // package_status email: what it says
	State  string    `json:"state,omitempty"`  // sending | retrying | sent | not_sent | superseded
	Error  string    `json:"error,omitempty"`  // super admins only: it can name internal services
}

// timeline merges what people did (order_events) with the emails (outbox),
// newest first.
func timeline(ctx context.Context, q *db.Queries, o db.GetAdminVendorOrderRow, superAdmin bool) ([]TimelineEntry, error) {
	events, err := q.ListOrderEvents(ctx, o.ID)
	if err != nil {
		return nil, fmt.Errorf("list order events: %w", err)
	}
	emails, err := q.ListOrderEmails(ctx, db.ListOrderEmailsParams{OrderID: o.OrderID.String(), VendorID: o.VendorID.String()})
	if err != nil {
		return nil, fmt.Errorf("list order emails: %w", err)
	}
	out := make([]TimelineEntry, 0, 1+len(events)+len(emails))
	out = append(out, TimelineEntry{Kind: "placed", At: o.CreatedAt})
	for _, ev := range events {
		x := TimelineEntry{Kind: ev.Kind, At: ev.CreatedAt, By: ev.ActorName}
		if ev.ByAdmin && superAdmin {
			x.By += " (TINGO admin)"
		} else if ev.ByAdmin {
			x.By = "TINGO admin"
		}
		if ev.Kind == eventNote {
			x.Text = ev.Value
		} else {
			x.From, x.To = ev.Was, ev.Value
		}
		out = append(out, x)
	}
	for _, m := range emails {
		x := TimelineEntry{Kind: "email", At: m.CreatedAt, ID: m.ID, Email: strings.TrimPrefix(m.Topic, "email."), Status: m.PackageStatus}
		failure := deref(m.LastError)
		switch {
		case m.Status == "done":
			x.State = "sent"
			if m.DoneAt != nil {
				x.At = *m.DoneAt
			}
		case m.Status == "dead" && failure == checkout.EmailSuperseded:
			x.State, failure = "superseded", ""
		case m.Status == "dead":
			x.State = "not_sent"
		case failure != "":
			x.State = "retrying"
		default:
			x.State = "sending"
		}
		if superAdmin {
			x.Error = failure
		}
		out = append(out, x)
	}
	// Stable: a change and its email share the transaction's time and keep this order.
	slices.SortStableFunc(out, func(a, b TimelineEntry) int { return a.At.Compare(b.At) })
	slices.Reverse(out)
	return out, nil
}

// addOrderNote adds a private note, also to a finished order.
func (h *handler) addOrderNote(c echo.Context) error {
	id, err := orderID(c)
	if err != nil {
		return err
	}
	var req struct {
		Text string `json:"text"`
	}
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	text := strings.TrimSpace(req.Text)
	if text == "" {
		return httpx.Validation(map[string]string{"text": "Write a note first."})
	}
	if utf8.RuneCountInString(text) > maxNoteLen {
		return httpx.Validation(map[string]string{"text": fmt.Sprintf("Must be at most %d characters.", maxNoteLen)})
	}
	if _, err := h.findPackage(c, id); err != nil {
		return err
	}
	if err := addEvent(c, h.q, id, eventNote, "", text); err != nil {
		return err
	}
	d, err := h.loadOrder(c, h.q, id)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusCreated, d)
}

// retryOrderEmail queues an email that was given up on once more.
func (h *handler) retryOrderEmail(c echo.Context) error {
	id, err := orderID(c)
	if err != nil {
		return err
	}
	o, err := h.findPackage(c, id)
	if err != nil {
		return err
	}
	ctx := c.Request().Context()
	emails, err := h.q.ListOrderEmails(ctx, db.ListOrderEmailsParams{OrderID: o.OrderID.String(), VendorID: o.VendorID.String()})
	if err != nil {
		return fmt.Errorf("list order emails: %w", err)
	}
	email, _ := strconv.ParseInt(c.Param("email"), 10, 64)
	if !slices.ContainsFunc(emails, func(m db.ListOrderEmailsRow) bool { return m.ID == email }) {
		return httpx.NotFound("Email not found.")
	}
	n, err := h.q.RetryOutbox(ctx, email)
	if err != nil {
		return fmt.Errorf("retry email: %w", err)
	}
	if n == 0 {
		return httpx.New(http.StatusConflict, "email_not_failed", "This email is already on its way or was sent.")
	}
	d, err := h.loadOrder(c, h.q, id)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, d)
}

// findPackage is the current vendor's order with this id, or 404.
func (h *handler) findPackage(c echo.Context, id uuid.UUID) (db.GetAdminVendorOrderRow, error) {
	o, err := h.q.GetAdminVendorOrder(c.Request().Context(), db.GetAdminVendorOrderParams{ID: id, VendorID: currentVendor(c).ID})
	if errors.Is(err, pgx.ErrNoRows) {
		return o, httpx.NotFound("Order not found.")
	}
	return o, err
}

// getPrimaryOrder is a whole order with all its packages, the shape of the
// shopper's order page. Vendors never get it: it shows other shops' sales.
func (h *handler) getPrimaryOrder(c echo.Context) error {
	ctx := c.Request().Context()
	o, err := h.q.GetOrderByNumber(ctx, c.Param("number"))
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Order not found.")
	}
	if err != nil {
		return fmt.Errorf("get order: %w", err)
	}
	h.carriers.RefreshTracking(ctx, h.q, o.ID)
	order, err := checkout.BuildOrder(ctx, h.q, o)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, order)
}

// phoneKey is what two spellings of one phone number share: the last 10 digits,
// so without the country code. nil when s is not a phone number. Same
// expression as orders_phone_idx.
func phoneKey(s string) *string {
	digits := strings.Map(func(r rune) rune {
		if strings.ContainsRune("+-() \t\r\n\f", r) {
			return -1
		}
		return r
	}, s)
	if len(digits) < 7 || strings.Trim(digits, "0123456789") != "" {
		return nil
	}
	digits = digits[max(0, len(digits)-10):]
	return &digits
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}
