package auth_test

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/auth"
	"github.com/admondtamang/simple-ecommerce/backend/internal/server"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/labstack/echo/v4"
)

const demoPass = "tingo-demo-pass" // seed password of every demo account

func setup(t *testing.T) (app.Deps, *echo.Echo) {
	d := testutil.NewDeps(t)
	return d, server.New(d)
}

func count(t *testing.T, d app.Deps, sql string, args ...any) int {
	t.Helper()
	var n int
	if err := d.Pool.QueryRow(context.Background(), sql, args...).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

type me struct {
	Email   string `json:"email"`
	Name    string `json:"name"`
	IsAdmin bool   `json:"is_admin"`
}

func TestPasswordHash(t *testing.T) {
	h, err := auth.HashPassword("correct horse battery")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(h, "$argon2id$v=19$m=19456,t=2,p=1$") {
		t.Fatalf("hash = %s", h)
	}
	if ok, err := auth.VerifyPassword(h, "correct horse battery"); !ok || err != nil {
		t.Fatalf("verify good = %v, %v", ok, err)
	}
	if ok, err := auth.VerifyPassword(h, "correct horse batterY"); ok || err != nil {
		t.Fatalf("verify bad = %v, %v", ok, err)
	}
	h2, _ := auth.HashPassword("correct horse battery")
	if h2 == h {
		t.Fatal("same password hashed twice gave the same hash (salt missing)")
	}
	for _, bad := range []string{"", "plain", "$argon2id$v=19$m=1,t=1,p=1$$", "$bcrypt$x$y$z$w"} {
		if _, err := auth.VerifyPassword(bad, "x"); err == nil {
			t.Errorf("VerifyPassword(%q) accepted a malformed hash", bad)
		}
	}
	if p := auth.PasswordProblem("short", ""); p == "" {
		t.Error("short password accepted")
	}
	if p := auth.PasswordProblem("ada@example.com", "ada@example.com"); p == "" {
		t.Error("email as password accepted")
	}
}

func TestRegisterSignInSignOut(t *testing.T) {
	d, e := setup(t)
	c := testutil.NewClient(t, e)

	testutil.Expect(t, c.Do(http.MethodGet, "/auth/me", nil), http.StatusUnauthorized)

	r := c.Do(http.MethodPost, "/auth/register", map[string]string{"email": "nope", "password": "short", "name": ""})
	testutil.Expect(t, r, http.StatusUnprocessableEntity)
	if f := testutil.Fields(t, r); f["email"] == "" || f["password"] == "" || f["name"] == "" {
		t.Fatalf("fields = %v", f)
	}

	r = c.Do(http.MethodPost, "/auth/register", map[string]string{"email": "ada@example.com", "password": "analytical-engine", "name": "Ada"})
	testutil.Expect(t, r, http.StatusCreated)
	if m := testutil.Decode[me](t, r); m.Email != "ada@example.com" || m.IsAdmin {
		t.Fatalf("me = %+v", m)
	}
	if c.Cookie(auth.CookieName) == "" {
		t.Fatal("no session cookie after sign-up")
	}
	// Only the token's hash is stored.
	if n := count(t, d, "SELECT count(*) FROM sessions WHERE token_hash = sha256(convert_to($1, 'UTF8'))", c.Cookie(auth.CookieName)); n != 1 {
		t.Fatalf("session rows for cookie = %d", n)
	}
	if n := count(t, d, "SELECT count(*) FROM users WHERE email = 'ada@example.com' AND password_hash LIKE '$argon2id$%'"); n != 1 {
		t.Fatal("password not stored as argon2id")
	}
	testutil.Expect(t, c.Do(http.MethodGet, "/auth/me", nil), http.StatusOK)

	// Same email again (any case) is refused.
	r = testutil.NewClient(t, e).Do(http.MethodPost, "/auth/register", map[string]string{"email": "ADA@example.com", "password": "another-password", "name": "Ada"})
	testutil.Expect(t, r, http.StatusConflict)

	// A customer cannot open the admin.
	testutil.Expect(t, c.Do(http.MethodGet, "/admin/me", nil), http.StatusForbidden)

	old := c.Cookie(auth.CookieName)
	testutil.Expect(t, c.Do(http.MethodPost, "/auth/logout", nil), http.StatusNoContent)
	testutil.Expect(t, c.Do(http.MethodGet, "/auth/me", nil), http.StatusUnauthorized)
	// The old cookie is dead on the server too.
	replay := testutil.NewClient(t, e)
	replay.SetCookie(auth.CookieName, old)
	testutil.Expect(t, replay.Do(http.MethodGet, "/auth/me", nil), http.StatusUnauthorized)

	// Sign in again; email is case-insensitive.
	r = c.Do(http.MethodPost, "/auth/login", map[string]string{"email": "Ada@Example.com", "password": "analytical-engine"})
	testutil.Expect(t, r, http.StatusOK)
	if c.Cookie(auth.CookieName) == old {
		t.Fatal("session token reused after sign-in")
	}

	// A seeded admin signs in with a password and reaches the admin.
	a := testutil.NewClient(t, e)
	r = a.Do(http.MethodPost, "/auth/login", map[string]string{"email": "owner@knitlab.co", "password": demoPass})
	testutil.Expect(t, r, http.StatusOK)
	if !testutil.Decode[me](t, r).IsAdmin {
		t.Fatal("owner is_admin = false")
	}
	testutil.Expect(t, a.Do(http.MethodGet, "/admin/me", nil), http.StatusOK)
}

func TestLoginFailuresAndLockout(t *testing.T) {
	_, e := setup(t)
	c := testutil.NewClient(t, e)

	r := c.Do(http.MethodPost, "/auth/login", map[string]string{"email": "nobody@example.com", "password": "whatever-123"})
	testutil.Expect(t, r, http.StatusUnauthorized)
	unknown := string(r.Body)

	r = c.Do(http.MethodPost, "/auth/login", map[string]string{"email": "shopper@tingo.store", "password": "wrong-password"})
	testutil.Expect(t, r, http.StatusUnauthorized)
	if string(r.Body) != unknown {
		t.Fatalf("wrong password and unknown email answer differently:\n%s\n%s", r.Body, unknown)
	}
	for i := 2; i <= 4; i++ {
		testutil.Expect(t, c.Do(http.MethodPost, "/auth/login", map[string]string{"email": "shopper@tingo.store", "password": "wrong-password"}), http.StatusUnauthorized)
	}
	// 5th wrong password locks the account …
	r = c.Do(http.MethodPost, "/auth/login", map[string]string{"email": "shopper@tingo.store", "password": "wrong-password"})
	testutil.Expect(t, r, http.StatusTooManyRequests)
	if code := testutil.ErrorCode(t, r); code != "account_locked" {
		t.Fatalf("code = %s", code)
	}
	// … even for the right password, until the lock ends.
	r = c.Do(http.MethodPost, "/auth/login", map[string]string{"email": "shopper@tingo.store", "password": demoPass})
	testutil.Expect(t, r, http.StatusTooManyRequests)
}

func TestLoginResetsFailureCount(t *testing.T) {
	d, e := setup(t)
	c := testutil.NewClient(t, e)
	for i := 0; i < 4; i++ {
		testutil.Expect(t, c.Do(http.MethodPost, "/auth/login", map[string]string{"email": "shopper@tingo.store", "password": "wrong-password"}), http.StatusUnauthorized)
	}
	testutil.Expect(t, c.Do(http.MethodPost, "/auth/login", map[string]string{"email": "shopper@tingo.store", "password": demoPass}), http.StatusOK)
	if n := count(t, d, "SELECT failed_logins FROM users WHERE email = 'shopper@tingo.store'"); n != 0 {
		t.Fatalf("failed_logins = %d after a good sign-in", n)
	}
}

func TestRateLimit(t *testing.T) {
	_, e := setup(t)
	c := testutil.NewClient(t, e)
	limited := false
	for i := 0; i < 25 && !limited; i++ {
		r := c.Do(http.MethodPost, "/auth/login", map[string]string{"email": fmt.Sprintf("x%d@example.com", i), "password": "whatever-123"})
		limited = r.Code == http.StatusTooManyRequests && testutil.ErrorCode(t, r) == "rate_limited"
	}
	if !limited {
		t.Fatal("25 rapid sign-in attempts from one IP were never rate limited")
	}
}

func TestChangePasswordEndsOtherSessions(t *testing.T) {
	_, e := setup(t)
	laptop, phone := testutil.NewClient(t, e), testutil.NewClient(t, e)
	for _, c := range []*testutil.Client{laptop, phone} {
		testutil.Expect(t, c.Do(http.MethodPost, "/auth/login", map[string]string{"email": "shopper@tingo.store", "password": demoPass}), http.StatusOK)
	}
	r := laptop.Do(http.MethodPost, "/auth/password", map[string]string{"current_password": "nope-nope-nope", "new_password": "brand-new-password"})
	testutil.Expect(t, r, http.StatusUnprocessableEntity)

	testutil.Expect(t, laptop.Do(http.MethodPost, "/auth/password",
		map[string]string{"current_password": demoPass, "new_password": "brand-new-password"}), http.StatusNoContent)
	testutil.Expect(t, laptop.Do(http.MethodGet, "/auth/me", nil), http.StatusOK)
	testutil.Expect(t, phone.Do(http.MethodGet, "/auth/me", nil), http.StatusUnauthorized)

	fresh := testutil.NewClient(t, e)
	testutil.Expect(t, fresh.Do(http.MethodPost, "/auth/login", map[string]string{"email": "shopper@tingo.store", "password": demoPass}), http.StatusUnauthorized)
	testutil.Expect(t, fresh.Do(http.MethodPost, "/auth/login", map[string]string{"email": "shopper@tingo.store", "password": "brand-new-password"}), http.StatusOK)
}

func TestForgotAndResetPassword(t *testing.T) {
	d, e := setup(t)
	ctx := context.Background()
	c := testutil.NewClient(t, e)

	// Unknown email: same answer, nothing queued.
	testutil.Expect(t, c.Do(http.MethodPost, "/auth/password/forgot", map[string]string{"email": "nobody@example.com"}), http.StatusNoContent)
	testutil.Expect(t, c.Do(http.MethodPost, "/auth/password/forgot", map[string]string{"email": "shopper@tingo.store"}), http.StatusNoContent)
	if n := count(t, d, "SELECT count(*) FROM outbox WHERE topic = $1", auth.TopicPasswordEmail); n != 1 {
		t.Fatalf("password emails queued = %d, want 1", n)
	}
	// The outbox holds no usable secret.
	if n := count(t, d, "SELECT count(*) FROM outbox WHERE topic = $1 AND payload ? 'token'", auth.TopicPasswordEmail); n != 0 {
		t.Fatal("outbox payload contains a token")
	}

	// A session elsewhere, to check it ends on reset.
	other := testutil.NewClient(t, e)
	testutil.Expect(t, other.Do(http.MethodPost, "/auth/login", map[string]string{"email": "shopper@tingo.store", "password": demoPass}), http.StatusOK)

	u, err := d.Q.GetUserByEmail(ctx, "shopper@tingo.store")
	if err != nil {
		t.Fatal(err)
	}
	raw, err := auth.NewPasswordLink(ctx, d.Q, u.ID, auth.PurposeReset, time.Now()) // what the worker emails
	if err != nil {
		t.Fatal(err)
	}

	r := c.Do(http.MethodPost, "/auth/password/reset", map[string]string{"token": raw, "password": "short"})
	testutil.Expect(t, r, http.StatusUnprocessableEntity) // the link survives a rejected password
	r = c.Do(http.MethodPost, "/auth/password/reset", map[string]string{"token": raw, "password": "a-fresh-password"})
	testutil.Expect(t, r, http.StatusOK)
	testutil.Expect(t, c.Do(http.MethodGet, "/auth/me", nil), http.StatusOK) // signed in
	testutil.Expect(t, other.Do(http.MethodGet, "/auth/me", nil), http.StatusUnauthorized)

	// Single use.
	r = testutil.NewClient(t, e).Do(http.MethodPost, "/auth/password/reset", map[string]string{"token": raw, "password": "yet-another-password"})
	testutil.Expect(t, r, http.StatusGone)
	testutil.Expect(t, testutil.NewClient(t, e).Do(http.MethodPost, "/auth/password/reset",
		map[string]string{"token": "made-up", "password": "yet-another-password"}), http.StatusGone)

	// Expired links do not work.
	old, _ := auth.NewPasswordLink(ctx, d.Q, u.ID, auth.PurposeReset, time.Now().Add(-2*time.Hour))
	testutil.Expect(t, testutil.NewClient(t, e).Do(http.MethodPost, "/auth/password/reset",
		map[string]string{"token": old, "password": "yet-another-password"}), http.StatusGone)
}

func TestCrossSiteRequestsBlocked(t *testing.T) {
	_, e := setup(t)
	c := testutil.NewClient(t, e)
	testutil.Expect(t, c.Do(http.MethodPost, "/auth/login", map[string]string{"email": "shopper@tingo.store", "password": demoPass}), http.StatusOK)

	r := c.Do(http.MethodPost, "/store/cart/items", map[string]any{"variant_id": "00000000-0000-0000-0000-000000000001", "quantity": 1},
		"Origin", "https://evil.example")
	testutil.Expect(t, r, http.StatusForbidden)
	testutil.Expect(t, c.Do(http.MethodPost, "/auth/logout", nil, "Origin", "https://evil.example"), http.StatusForbidden)
	// Same-origin (the store) passes.
	// A page may call the API on its own hostname (vendor sites need no setting), but not over another scheme.
	testutil.Expect(t, c.Do(http.MethodPost, "/auth/logout", nil, "Origin", "https://example.com"), http.StatusForbidden)
	testutil.Expect(t, c.Do(http.MethodPost, "/auth/logout", nil, "Origin", "http://example.com"), http.StatusNoContent) // httptest's Host
	testutil.Expect(t, c.Do(http.MethodPost, "/auth/logout", nil, "Origin", "http://localhost:3000"), http.StatusNoContent)
}

func TestBootstrapSuperAdmin(t *testing.T) {
	d, e := setup(t)
	ctx := context.Background()

	if _, err := auth.BootstrapSuperAdmin(ctx, d.Pool, d.Q, "not-an-email", "", time.Now()); err == nil {
		t.Fatal("invalid email accepted")
	}

	// New account: super admin with a one-time invite link to set a password.
	res, err := auth.BootstrapSuperAdmin(ctx, d.Pool, d.Q, " ops@example.com ", "Ops", time.Now())
	if err != nil || res.Token == "" || res.Email != "ops@example.com" {
		t.Fatalf("bootstrap: %+v, %v", res, err)
	}
	c := testutil.NewClient(t, e)
	testutil.Expect(t, c.Do(http.MethodPost, "/auth/password/reset", map[string]string{"token": res.Token, "password": "a-strong-ops-password"}), http.StatusOK)
	testutil.Expect(t, c.Do(http.MethodGet, "/admin/platform/orgs", nil), http.StatusOK)

	// Existing account with a password: granted, password untouched, no link.
	res, err = auth.BootstrapSuperAdmin(ctx, d.Pool, d.Q, "shopper@tingo.store", "", time.Now())
	if err != nil || res.Token != "" {
		t.Fatalf("existing account: %+v, %v", res, err)
	}
	c2 := testutil.NewClient(t, e)
	testutil.Expect(t, c2.Do(http.MethodPost, "/auth/login", map[string]string{"email": "shopper@tingo.store", "password": demoPass}), http.StatusOK)
	testutil.Expect(t, c2.Do(http.MethodGet, "/admin/platform/orgs", nil), http.StatusOK)
}
