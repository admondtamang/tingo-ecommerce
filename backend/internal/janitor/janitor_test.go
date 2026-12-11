package janitor_test

import (
	"context"
	"testing"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/janitor"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
)

func TestSweep(t *testing.T) {
	d := testutil.NewDeps(t)
	ctx := context.Background()
	exec := func(sql string) {
		t.Helper()
		if _, err := d.Pool.Exec(ctx, sql); err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO sessions (token_hash, user_id, expires_at)
	      SELECT decode(md5(email), 'hex'), id, now() - interval '1 minute' FROM users WHERE email = 'shopper@tingo.store'`)
	exec(`INSERT INTO sessions (token_hash, user_id, expires_at)
	      SELECT decode(md5(email || 'live'), 'hex'), id, now() + interval '1 day' FROM users WHERE email = 'shopper@tingo.store'`)
	exec(`INSERT INTO password_tokens (token_hash, user_id, purpose, expires_at)
	      SELECT decode(md5(email), 'hex'), id, 'reset', now() - interval '8 days' FROM users WHERE email = 'shopper@tingo.store'`)
	exec(`INSERT INTO password_tokens (token_hash, user_id, purpose, expires_at)
	      SELECT decode(md5(email || 'recent'), 'hex'), id, 'reset', now() - interval '1 hour' FROM users WHERE email = 'shopper@tingo.store'`)

	got := janitor.Sweep(ctx, d, time.Now())
	if got["expired sessions"] != 1 || got["old password links"] != 1 {
		t.Fatalf("swept = %v", got)
	}
	var sessions, tokens int
	_ = d.Pool.QueryRow(ctx, "SELECT count(*) FROM sessions").Scan(&sessions)
	_ = d.Pool.QueryRow(ctx, "SELECT count(*) FROM password_tokens").Scan(&tokens)
	if sessions != 1 || tokens != 1 {
		t.Fatalf("left: %d sessions, %d tokens (want the live session and the recent token)", sessions, tokens)
	}
}
