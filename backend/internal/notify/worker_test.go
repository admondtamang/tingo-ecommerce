package notify

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/mail"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/address"
	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
	"github.com/admondtamang/simple-ecommerce/backend/internal/checkout"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/google/uuid"
)

type fakeMailer struct {
	mu   sync.Mutex
	sent []Message
	err  error
}

func (f *fakeMailer) Send(_ context.Context, m Message) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.err != nil {
		return f.err
	}
	f.sent = append(f.sent, m)
	return nil
}

// placeOrder creates a guest cart in the database and checks it out.
func placeOrder(t *testing.T, d app.Deps, req cart.Customer, coupon string, slugsSizes ...[2]string) checkout.Order {
	t.Helper()
	ctx := context.Background()
	raw, hash, err := cart.NewToken()
	if err != nil {
		t.Fatal(err)
	}
	c, err := d.Q.CreateGuestCart(ctx, hash)
	if err != nil {
		t.Fatal(err)
	}
	for _, ss := range slugsSizes {
		var vid uuid.UUID
		if err := d.Pool.QueryRow(ctx, `SELECT pv.id FROM product_variants pv JOIN products p ON p.id = pv.product_id
			WHERE p.slug = $1 AND pv.size = $2`, ss[0], ss[1]).Scan(&vid); err != nil {
			t.Fatal(err)
		}
		if _, err := d.Q.UpsertCartItem(ctx, db.UpsertCartItemParams{CartID: c.ID, VariantID: vid, Quantity: 1}); err != nil {
			t.Fatal(err)
		}
	}
	if coupon != "" {
		cp, err := d.Q.GetCouponByCode(ctx, coupon)
		if err != nil {
			t.Fatal(err)
		}
		if err := d.Q.SetCartCoupon(ctx, db.SetCartCouponParams{ID: c.ID, CouponID: uuid.NullUUID{UUID: cp.ID, Valid: true}}); err != nil {
			t.Fatal(err)
		}
	}
	custJSON, _ := json.Marshal(req)
	if err := d.Q.SetCartCustomer(ctx, db.SetCartCustomerParams{ID: c.ID, Customer: custJSON}); err != nil {
		t.Fatal(err)
	}
	method, area := cart.MethodCOD, cart.AreaOutsideValley // the area only counts for vendors that charge by area (Yangla)
	if err := d.Q.SetCartShippingMethod(ctx, db.SetCartShippingMethodParams{ID: c.ID, ShippingMethod: &method, DeliveryArea: &area}); err != nil {
		t.Fatal(err)
	}
	fresh, err := d.Q.LockCart(ctx, c.ID)
	if err != nil {
		t.Fatal(err)
	}
	view, _, err := cart.Load(ctx, d.Q, fresh, time.Now(), cart.Rates{})
	if err != nil {
		t.Fatal(err)
	}
	o, err := checkout.NewService(d, nil).Place(ctx, cart.Owner{Token: raw}, checkout.Request{ExpectedTotal: &view.Totals.Total})
	if err != nil {
		t.Fatalf("place order: %v", err)
	}
	return o
}

func request() cart.Customer {
	return cart.Customer{
		Email: "ada@example.com",
		Phone: "+1 503 555 0100",
		Name:  "Ada <Lovelace>",
		Address: &address.Address{Line1: "12 Analytical St", City: "Portland", State: "OR", StateCode: "OR",
			PostalCode: "97201", CountryCode: "US"},
		Note: `Ring twice <script>alert("x")</script>`,
	}
}

type outboxRow struct {
	Topic     string
	Status    string
	Attempts  int
	RunAt     time.Time
	LastError *string
}

func outboxRows(t *testing.T, d app.Deps) []outboxRow {
	t.Helper()
	rows, err := d.Pool.Query(context.Background(), `SELECT topic, status, attempts, run_at, last_error FROM outbox ORDER BY id`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out []outboxRow
	for rows.Next() {
		var r outboxRow
		if err := rows.Scan(&r.Topic, &r.Status, &r.Attempts, &r.RunAt, &r.LastError); err != nil {
			t.Fatal(err)
		}
		out = append(out, r)
	}
	return out
}

func TestProcessBatchSendsBothEmails(t *testing.T) {
	d := testutil.NewDeps(t)
	o := placeOrder(t, d, request(), "WELCOME10",
		[2]string{"everyday-pullover-hoodie", "M"}, [2]string{"heavyweight-boxy-tee", "L"})

	m := &fakeMailer{}
	n, err := NewProcessor(d, m).ProcessBatch(context.Background())
	if err != nil || n != 2 {
		t.Fatalf("processed %d, err %v", n, err)
	}
	if len(m.sent) != 2 {
		t.Fatalf("sent %d emails", len(m.sent))
	}
	byTo := map[string]Message{}
	for _, msg := range m.sent {
		byTo[msg.To] = msg
		if !strings.Contains(msg.Subject, o.Number) || !strings.Contains(msg.Text, o.Number) || !strings.Contains(msg.HTML, o.Number) {
			t.Errorf("order number missing from %q", msg.Subject)
		}
	}

	cust, ok := byTo["ada@example.com"]
	if !ok {
		t.Fatalf("no customer email; recipients %v", keys(byTo))
	}
	if cust.Subject != "Your TINGO order "+o.Number+" is confirmed" {
		t.Errorf("customer subject %q", cust.Subject)
	}
	pay := "Pay " + cart.Money(o.Totals.Total, o.Totals.Currency) + " in cash on delivery"
	for _, want := range []string{"Shipping (Cash on delivery): Free", "Portland, OR 97201", pay, "Everyday Pullover Hoodie", "Heavyweight Boxy Tee", "KnitLab Studio", "Base Loom Co.",
		cart.Money(o.Totals.Discount, o.Totals.Currency), "12 Analytical St"} {
		if !strings.Contains(cust.Text, want) {
			t.Errorf("customer text missing %q", want)
		}
	}
	if !strings.Contains(cust.HTML, "#29ABE2") || !strings.Contains(cust.HTML, "Ada &lt;Lovelace&gt;") {
		t.Error("customer html not styled/escaped")
	}

	vendor, ok := byTo["ops@knitlab.co"]
	if !ok {
		t.Fatalf("no KnitLab email; recipients %v", keys(byTo))
	}
	if vendor.Subject != "New Cash on Delivery order "+o.Number+" — KnitLab Studio" {
		t.Errorf("vendor subject %q", vendor.Subject)
	}
	if strings.Contains(vendor.Text, "Heavyweight Boxy Tee") || !strings.Contains(vendor.Text, "Everyday Pullover Hoodie") {
		t.Error("vendor email must list only the vendor's items")
	}
	var knitTotal int64
	for _, vo := range o.VendorOrders {
		if vo.Vendor.Name == "KnitLab Studio" {
			knitTotal = vo.Total
		}
	}
	for _, want := range []string{cart.Money(knitTotal, o.Totals.Currency), "ada@example.com", "+1 503 555 0100", "Ring twice"} {
		if !strings.Contains(vendor.Text, want) {
			t.Errorf("vendor text missing %q", want)
		}
	}
	if strings.Contains(vendor.HTML, "<script>") || !strings.Contains(vendor.HTML, "&lt;script&gt;") {
		t.Error("note not escaped in vendor html")
	}

	for _, r := range outboxRows(t, d) {
		if r.Status != "done" {
			t.Errorf("row %s status %s", r.Topic, r.Status)
		}
	}
	// Nothing left to do.
	if n, err := NewProcessor(d, m).ProcessBatch(context.Background()); n != 0 || err != nil {
		t.Errorf("second batch %d %v", n, err)
	}
}

// Both emails show the order's currency and delivery area, also after the vendor switched to another currency.
func TestEmailsInNPR(t *testing.T) {
	d := testutil.NewDeps(t)
	placeOrder(t, d, request(), "WELCOME10", [2]string{"white-tee", "M"})
	if _, err := d.Pool.Exec(context.Background(), `UPDATE vendors SET currency = 'USD', outside_valley_fee_cents = NULL WHERE slug = 'yangla-clothing'`); err != nil {
		t.Fatal(err)
	}
	m := &fakeMailer{}
	if n, err := NewProcessor(d, m).ProcessBatch(context.Background()); err != nil || n != 2 || len(m.sent) != 2 {
		t.Fatalf("processed %d, sent %d, err %v", n, len(m.sent), err)
	}
	for _, msg := range m.sent {
		for _, want := range []string{"Rs 1,200", "Rs 120", "Rs 200", "Rs 1,280", // price, discount, delivery, total
			"Shipping (Cash on delivery, outside Kathmandu Valley)"} {
			if !strings.Contains(msg.Text, want) || !strings.Contains(msg.HTML, want) {
				t.Errorf("%s: missing %q in %s", msg.To, want, msg.Text)
			}
		}
		if strings.Contains(msg.Text, "$") {
			t.Errorf("%s: dollars in an NPR order: %s", msg.To, msg.Text)
		}
	}
}

func TestOrderLinkUsesSite(t *testing.T) {
	for _, tc := range []struct{ name, site, want string }{
		{"no site: STORE_URL", "", "https://tingo.example/orders/"},
		{"vendor site", "https://vendor.example", "https://vendor.example/orders/"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			d := testutil.NewDeps(t)
			d.Cfg.StoreURL = "https://tingo.example"
			o := placeOrder(t, d, request(), "", [2]string{"everyday-pullover-hoodie", "M"})
			if tc.site != "" {
				if _, err := d.Pool.Exec(context.Background(), `UPDATE outbox SET payload = payload || jsonb_build_object('site', $1::text)
					WHERE topic = $2`, tc.site, checkout.TopicOrderConfirmation); err != nil {
					t.Fatal(err)
				}
			}
			m := &fakeMailer{}
			if _, err := NewProcessor(d, m).ProcessBatch(context.Background()); err != nil {
				t.Fatal(err)
			}
			for _, msg := range m.sent {
				if msg.To == "ada@example.com" {
					if want := tc.want + o.Number; !strings.Contains(msg.Text, want) || !strings.Contains(msg.HTML, want) {
						t.Errorf("email does not link to %s:\n%s", want, msg.Text)
					}
					return
				}
			}
			t.Fatal("no customer email")
		})
	}
}

func TestProcessBatchRetriesOnFailure(t *testing.T) {
	d := testutil.NewDeps(t)
	req := request()
	req.Email = "" // phone only: just the vendor email
	placeOrder(t, d, req, "", [2]string{"everyday-pullover-hoodie", "M"})

	start := time.Now()
	n, err := NewProcessor(d, &fakeMailer{err: errors.New("smtp: connection refused")}).ProcessBatch(context.Background())
	if err != nil || n != 1 {
		t.Fatalf("processed %d, err %v", n, err)
	}
	rows := outboxRows(t, d)
	if len(rows) != 1 {
		t.Fatalf("rows %+v", rows)
	}
	r := rows[0]
	if r.Status != "pending" || r.Attempts != 1 || r.LastError == nil || !strings.Contains(*r.LastError, "connection refused") {
		t.Errorf("row %+v", r)
	}
	// First retry waits 5s (attempts=1 → 5s·2^0), not 10s.
	if wait := r.RunAt.Sub(start); wait < 5*time.Second-time.Millisecond || wait >= 9*time.Second {
		t.Errorf("first retry scheduled %v after start, want ~5s", wait)
	}
}

func TestProcessBatchDeadLetters(t *testing.T) {
	d := testutil.NewDeps(t)
	ctx := context.Background()
	placeOrder(t, d, request(), "", [2]string{"french-terry-crewneck", "S"}) // KnitLab: 2 rows
	if err := d.Q.EnqueueOutbox(ctx, db.EnqueueOutboxParams{Topic: "email.bogus", Payload: []byte(`{}`)}); err != nil {
		t.Fatal(err)
	}
	// Last attempt for the real rows.
	if _, err := d.Pool.Exec(ctx, `UPDATE outbox SET attempts = 55 WHERE topic <> 'email.bogus'`); err != nil {
		t.Fatal(err)
	}
	if _, err := NewProcessor(d, &fakeMailer{err: errors.New("boom")}).ProcessBatch(ctx); err != nil {
		t.Fatal(err)
	}
	for _, r := range outboxRows(t, d) {
		if r.Status != "dead" || r.LastError == nil {
			t.Errorf("row %+v not dead", r)
		}
	}
}

func TestBackoff(t *testing.T) {
	for attempts, want := range map[int32]time.Duration{
		0: 5 * time.Second, 1: 5 * time.Second, 2: 10 * time.Second, 4: 40 * time.Second,
		9: 21*time.Minute + 20*time.Second, 10: 30 * time.Minute, 60: 30 * time.Minute,
	} {
		if got := backoff(attempts); got != want {
			t.Errorf("backoff(%d) = %v, want %v", attempts, got, want)
		}
	}
}

func TestBuildMIME(t *testing.T) {
	from, _ := mail.ParseAddress("TINGO <orders@tingo.store>")
	to, _ := mail.ParseAddress("ops@knitlab.co")
	raw, err := buildMIME(from, to, Message{
		Subject: "New Cash on Delivery order TG-84292 — KnitLab Studio",
		Text:    "hello\nworld", HTML: "<p>hello</p>",
	}, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	msg, err := mail.ReadMessage(strings.NewReader(string(raw)))
	if err != nil {
		t.Fatal(err)
	}
	subj, err := new(mime.WordDecoder).DecodeHeader(msg.Header.Get("Subject"))
	if err != nil || subj != "New Cash on Delivery order TG-84292 — KnitLab Studio" {
		t.Errorf("subject %q %v", subj, err)
	}
	for _, h := range []string{"From", "To", "Date", "Message-ID", "MIME-Version"} {
		if msg.Header.Get(h) == "" {
			t.Errorf("missing header %s", h)
		}
	}
	if !strings.HasPrefix(msg.Header.Get("Content-Type"), "multipart/alternative;") {
		t.Errorf("content-type %q", msg.Header.Get("Content-Type"))
	}
	body, _ := io.ReadAll(msg.Body)
	if !strings.Contains(string(body), "text/plain") || !strings.Contains(string(body), "text/html") {
		t.Error("missing parts")
	}
}

func keys(m map[string]Message) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	return out
}
