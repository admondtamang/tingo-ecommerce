package admin

import (
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestSessionRoundTrip(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)
	s := newSessions("test-secret")
	s.now = func() time.Time { return now }
	id := uuid.New()

	v, exp := s.issue(id)
	if !exp.Equal(now.Add(sessionTTL)) {
		t.Fatalf("expires = %v", exp)
	}
	if got, err := s.verify(v); err != nil || got != id {
		t.Fatalf("verify = %v, %v", got, err)
	}

	// Tampered payload or signature.
	p, sig, _ := strings.Cut(v, ".")
	flip := func(x string) string {
		b := []byte(x)
		if b[2] == 'A' {
			b[2] = 'B'
		} else {
			b[2] = 'A'
		}
		return string(b)
	}
	for _, bad := range []string{flip(p) + "." + sig, p + "." + flip(sig), p, "", "x.y"} {
		if _, err := s.verify(bad); err == nil {
			t.Fatalf("accepted %q", bad)
		}
	}

	// Another secret (e.g. after a restart without SESSION_SECRET).
	if _, err := newSessions("other").verify(v); err == nil {
		t.Fatal("accepted cookie signed with another secret")
	}

	// Expired.
	now = now.Add(sessionTTL)
	if _, err := s.verify(v); err == nil {
		t.Fatal("accepted expired cookie")
	}
}

func TestTransitions(t *testing.T) {
	cases := []struct {
		from, to string
		ok       bool
	}{
		{StatusPending, StatusOutForDelivery, true},
		{StatusPending, StatusCancelled, true},
		{StatusPending, StatusCollected, false},
		{StatusOutForDelivery, StatusCollected, true},
		{StatusOutForDelivery, StatusCancelled, true},
		{StatusOutForDelivery, StatusPending, false},
		{StatusCollected, StatusCancelled, false},
		{StatusCancelled, StatusPending, false},
		{StatusPending, "shipped", false},
	}
	for _, c := range cases {
		if got := canMove(c.from, c.to); got != c.ok {
			t.Errorf("%s → %s = %v, want %v", c.from, c.to, got, c.ok)
		}
	}
}
