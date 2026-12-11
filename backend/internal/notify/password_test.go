package notify

import (
	"context"
	"crypto/sha256"
	"net/url"
	"regexp"
	"strings"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/auth"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
)

var linkRe = regexp.MustCompile(`/reset-password\?token=([A-Za-z0-9_%-]+)`)

func TestPasswordEmails(t *testing.T) {
	d := testutil.NewDeps(t)
	ctx := context.Background()
	m := &fakeMailer{}
	p := NewProcessor(d, m)

	shopper, err := d.Q.GetUserByEmail(ctx, "shopper@tingo.store")
	if err != nil {
		t.Fatal(err)
	}
	invited, err := d.Q.EnsureUserByEmail(ctx, db.EnsureUserByEmailParams{Email: "new@knitlab.co", Name: "Nia"})
	if err != nil {
		t.Fatal(err)
	}
	for _, pl := range []auth.PasswordEmailPayload{
		{UserID: shopper.ID, Purpose: auth.PurposeReset},
		{UserID: invited.ID, Purpose: auth.PurposeInvite, OrgName: "Northwind Collective"},
		{UserID: shopper.ID, Purpose: auth.PurposeInvite, OrgName: "Northwind Collective"}, // has a password already
	} {
		if err := auth.EnqueuePasswordEmail(ctx, d.Q, pl); err != nil {
			t.Fatal(err)
		}
	}
	if n, err := p.ProcessBatch(ctx); err != nil || n != 3 {
		t.Fatalf("ProcessBatch = %d, %v", n, err)
	}
	if len(m.sent) != 3 {
		t.Fatalf("sent %d emails", len(m.sent))
	}
	reset, invite, joined := m.sent[0], m.sent[1], m.sent[2]
	if reset.To != "shopper@tingo.store" || !strings.Contains(reset.Subject, "Reset") || !strings.Contains(reset.Text, "expires in 1 hour") {
		t.Fatalf("reset email = %+v", reset)
	}
	if invite.To != "new@knitlab.co" || !strings.Contains(invite.Subject, "Northwind Collective") || !strings.Contains(invite.Text, "7 days") {
		t.Fatalf("invite email = %+v", invite)
	}
	if linkRe.MatchString(joined.Text) || !strings.Contains(joined.Text, "/admin/login") {
		t.Fatalf("invite for an account with a password should link to sign-in: %s", joined.Text)
	}

	// The emailed link is a working one-time token.
	match := linkRe.FindStringSubmatch(invite.Text)
	if match == nil {
		t.Fatalf("no link in %s", invite.Text)
	}
	raw, _ := url.QueryUnescape(match[1])
	if !strings.Contains(invite.HTML, match[1]) {
		t.Fatal("HTML part has a different link")
	}
	tok, err := d.Q.UsePasswordToken(ctx, sha256Of(raw))
	if err != nil || tok.UserID != invited.ID || tok.Purpose != auth.PurposeInvite {
		t.Fatalf("token from email: %+v, %v", tok, err)
	}
}

func sha256Of(s string) []byte {
	sum := sha256.Sum256([]byte(s))
	return sum[:]
}
