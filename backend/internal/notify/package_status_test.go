package notify

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
	"github.com/admondtamang/simple-ecommerce/backend/internal/checkout"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
)

const trackingNumber = "1Z12345E0205271688"

// movePackage puts a vendor's package in a status and queues its email, as the admin does.
func movePackage(t *testing.T, d app.Deps, o checkout.Order, vendor, status, tracking string) {
	t.Helper()
	ctx := context.Background()
	if _, err := d.Pool.Exec(ctx, `UPDATE vendor_orders vo SET status = $3, tracking_number = NULLIF($4, ''),
		tracking_carrier = CASE WHEN $4 <> '' THEN 'ups' END
		FROM orders o, vendors v WHERE o.id = vo.order_id AND v.id = vo.vendor_id AND o.number = $1 AND v.slug = $2`, o.Number, vendor, status, tracking); err != nil {
		t.Fatal(err)
	}
	row, err := d.Q.GetOrderByNumber(ctx, o.Number)
	if err != nil {
		t.Fatal(err)
	}
	vos, err := d.Q.ListVendorOrdersForOrder(ctx, row.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, vo := range vos {
		v, err := d.Q.GetVendor(ctx, vo.VendorID)
		if err != nil {
			t.Fatal(err)
		}
		if v.Slug == vendor {
			if err := checkout.EnqueuePackageStatus(ctx, d.Q, db.VendorOrder{ID: vo.ID, OrderID: vo.OrderID, VendorID: vo.VendorID}, status); err != nil {
				t.Fatal(err)
			}
		}
	}
}

// sendAll delivers what is queued and returns the messages.
func sendAll(t *testing.T, d app.Deps) []Message {
	t.Helper()
	m := &fakeMailer{}
	if _, err := NewProcessor(d, m).ProcessBatch(context.Background()); err != nil {
		t.Fatal(err)
	}
	return m.sent
}

func TestPackageStatusEmails(t *testing.T) {
	d := testutil.NewDeps(t)
	d.Cfg.StoreURL = "https://tingo.example"
	o := placeOrder(t, d, request(), "WELCOME10", [2]string{"everyday-pullover-hoodie", "M"}, [2]string{"heavyweight-boxy-tee", "L"})
	if _, err := d.Pool.Exec(context.Background(), `UPDATE orders SET site = 'https://vendor.example'`); err != nil {
		t.Fatal(err)
	}
	sendAll(t, d) // confirmation and vendor emails
	total := map[string]string{}
	for _, vo := range o.VendorOrders {
		total[vo.Vendor.Name] = cart.Money(vo.Total, o.Totals.Currency)
	}

	check := func(sent []Message, subject string, want, not []string) {
		t.Helper()
		if len(sent) != 1 || sent[0].To != "ada@example.com" || sent[0].Subject != subject {
			t.Fatalf("sent %+v, want one %q", sent, subject)
		}
		for name, body := range map[string]string{"text": sent[0].Text, "html": sent[0].HTML} {
			for _, w := range want {
				if !strings.Contains(body, w) {
					t.Errorf("%s misses %q:\n%s", name, w, body)
				}
			}
			for _, n := range not {
				if strings.Contains(body, n) {
					t.Errorf("%s has %q:\n%s", name, n, body)
				}
			}
		}
	}

	// On its way, without and with a tracking number: only this package's items and cash.
	movePackage(t, d, o, "knitlab", "out_for_delivery", "")
	link := "https://vendor.example/orders/" + o.Number // the site it was placed on, not STORE_URL
	check(sendAll(t, d), "Your package from KnitLab Studio is on its way ("+o.Number+")",
		[]string{total["KnitLab Studio"], "in cash", "Everyday Pullover Hoodie", "12 Analytical St", link},
		[]string{"Heavyweight Boxy Tee", total["Base Loom Co."], "ups.com", "script"})
	movePackage(t, d, o, "knitlab", "out_for_delivery", trackingNumber)
	check(sendAll(t, d), "Your package from KnitLab Studio is on its way ("+o.Number+")",
		[]string{trackingNumber, "https://www.ups.com/track?tracknum=" + trackingNumber}, nil)

	// Cancelled: nothing to pay, and the other package still comes.
	movePackage(t, d, o, "base-loom", "cancelled", "")
	check(sendAll(t, d), "Your package from Base Loom Co. was cancelled ("+o.Number+")",
		[]string{"nothing to pay", "Heavyweight Boxy Tee", "other package", link}, []string{"Everyday Pullover Hoodie", "in cash", trackingNumber})
	// The last one too: no other package to mention.
	movePackage(t, d, o, "knitlab", "cancelled", trackingNumber)
	check(sendAll(t, d), "Your package from KnitLab Studio was cancelled ("+o.Number+")", []string{"nothing to pay"}, []string{"other package", "ups.com"})
}

// The order changed before the email left: it is dropped, not sent and not retried.
func TestPackageStatusSuperseded(t *testing.T) {
	d := testutil.NewDeps(t)
	o := placeOrder(t, d, request(), "", [2]string{"white-tee", "M"}) // NPR
	sendAll(t, d)
	movePackage(t, d, o, "yangla-clothing", "out_for_delivery", "")
	movePackage(t, d, o, "yangla-clothing", "cancelled", "")
	sent := sendAll(t, d)
	if len(sent) != 1 || !strings.Contains(sent[0].Subject, "was cancelled") {
		t.Fatalf("sent %+v", sent)
	}
	rows := outboxRows(t, d)
	if r := rows[len(rows)-2]; r.Status != "dead" || r.LastError == nil || *r.LastError != checkout.EmailSuperseded {
		t.Errorf("superseded row %+v", r)
	}

	movePackage(t, d, o, "yangla-clothing", "out_for_delivery", "")
	if sent := sendAll(t, d); len(sent) != 1 || !strings.Contains(sent[0].Text, "Rs 1,400") { // Rs 1,200 + Rs 200 outside the valley
		t.Errorf("NPR %+v", sent)
	}
}

func TestPackageStatusNeedsAnEmail(t *testing.T) {
	d := testutil.NewDeps(t)
	req := request()
	req.Email = ""
	o := placeOrder(t, d, req, "", [2]string{"white-tee", "M"})
	before := len(outboxRows(t, d))
	movePackage(t, d, o, "yangla-clothing", "out_for_delivery", "")
	if n := len(outboxRows(t, d)); n != before {
		t.Errorf("queued %d emails for an order without an address", n-before)
	}
	// A payload that names no package can never be sent.
	b, _ := json.Marshal(map[string]string{"status": "cancelled"})
	if err := d.Q.EnqueueOutbox(context.Background(), db.EnqueueOutboxParams{Topic: checkout.TopicPackageStatus, Payload: b}); err != nil {
		t.Fatal(err)
	}
	sendAll(t, d)
	rows := outboxRows(t, d)
	if r := rows[len(rows)-1]; r.Status != "dead" {
		t.Errorf("bad payload %+v", r)
	}
}

// A mail server that is down for most of a day must not lose emails.
func TestRetriesLastADay(t *testing.T) {
	var total time.Duration
	for i := int32(1); i < maxAttempts; i++ {
		total += backoff(i)
	}
	if total < 23*time.Hour || total > 25*time.Hour {
		t.Errorf("gives up after %v, want about 24h", total)
	}
}
