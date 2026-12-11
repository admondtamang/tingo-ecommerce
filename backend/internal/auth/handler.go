// Package auth is the built-in email + password sign-in shared by the store
// (customers) and the admin (org members, super admins).
//
//   - Passwords: argon2id. Five wrong passwords in a row lock the account for 15 minutes;
//     auth POSTs are also rate limited per client IP.
//   - Sessions: random token in an HttpOnly, SameSite=Lax cookie; only its SHA-256 is stored.
//   - Forgotten passwords and invitations: one-time links sent through the outbox.
package auth

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/admondtamang/simple-ecommerce/backend/internal/app"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
	"golang.org/x/time/rate"
)

const (
	maxFailedLogins = 5
	lockoutFor      = 15 * time.Minute
	maxNameLen      = 100

	// Per client IP, over all auth POSTs: a burst of 20, then one every 3 s.
	rateBurst = 20
	rateEvery = 3 * time.Second
)

// SignInHook runs after a successful sign-in or sign-up (e.g. adopt the guest
// cart). It gets the request so it can read headers such as Cart-Token. A hook
// error is logged; it does not undo the sign-in.
type SignInHook func(ctx context.Context, c echo.Context, userID uuid.UUID) error

type handler struct {
	pool  *pgxpool.Pool
	q     *db.Queries
	sess  *Sessions
	d     app.Deps
	hooks []SignInHook
	now   func() time.Time
}

// Me is the signed-in account (web/lib/types.ts Account).
type Me struct {
	ID           uuid.UUID `json:"id"`
	Email        string    `json:"email"`
	Name         string    `json:"name"`
	IsSuperAdmin bool      `json:"is_super_admin"`
	// IsAdmin: may open the admin (super admin or member of an organization).
	IsAdmin bool `json:"is_admin"`
}

// Register mounts /auth and returns the Sessions for other modules to use.
func Register(g *echo.Group, d app.Deps, sess *Sessions, hooks ...SignInHook) {
	h := &handler{pool: d.Pool, q: d.Q, sess: sess, d: d, hooks: hooks, now: time.Now}
	limit := middleware.RateLimiterWithConfig(middleware.RateLimiterConfig{
		Store: middleware.NewRateLimiterMemoryStoreWithConfig(middleware.RateLimiterMemoryStoreConfig{
			Rate: rate.Every(rateEvery), Burst: rateBurst, ExpiresIn: 10 * time.Minute,
		}),
		IdentifierExtractor: func(c echo.Context) (string, error) { return c.RealIP(), nil },
		ErrorHandler: func(c echo.Context, err error) error {
			return httpx.New(http.StatusForbidden, "forbidden", "Request blocked.")
		},
		DenyHandler: func(c echo.Context, _ string, _ error) error {
			return httpx.New(http.StatusTooManyRequests, "rate_limited", "Too many attempts. Please wait a minute and try again.")
		},
	})

	g.POST("/register", h.register, limit)
	g.POST("/login", h.login, limit)
	g.POST("/logout", h.logout)
	g.POST("/password/forgot", h.forgotPassword, limit)
	g.POST("/password/reset", h.resetPassword, limit)

	me := g.Group("", RequireUser)
	me.GET("/me", h.me)
	me.PATCH("/me", h.updateMe)
	me.POST("/password", h.changePassword, limit)
}

func (h *handler) buildMe(ctx context.Context, u db.User) (Me, error) {
	me := Me{ID: u.ID, Email: u.Email, Name: u.Name, IsSuperAdmin: u.IsSuperAdmin, IsAdmin: u.IsSuperAdmin}
	if !me.IsAdmin {
		ms, err := h.q.ListMembershipsForUser(ctx, u.ID)
		if err != nil {
			return me, fmt.Errorf("list memberships: %w", err)
		}
		me.IsAdmin = len(ms) > 0
	}
	return me, nil
}

// signedIn starts the session, runs the hooks and answers with the account.
func (h *handler) signedIn(c echo.Context, status int, u db.User) error {
	ctx := c.Request().Context()
	if err := h.sess.Issue(ctx, h.q, c, u.ID); err != nil {
		return err
	}
	for _, hook := range h.hooks {
		if err := hook(ctx, c, u.ID); err != nil {
			h.d.Log.Warn("sign-in hook failed", "user", u.ID, "err", err)
		}
	}
	me, err := h.buildMe(ctx, u)
	if err != nil {
		return err
	}
	return c.JSON(status, me)
}

func normalizeEmail(s string) string { return strings.TrimSpace(s) }

// ── Sign up / sign in ───────────────────────────────────────────────

type registerRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
	Name     string `json:"name"`
}

func (h *handler) register(c echo.Context) error {
	var req registerRequest
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	req.Email, req.Name = normalizeEmail(req.Email), strings.TrimSpace(req.Name)
	fields := map[string]string{}
	if !httpx.ValidEmail(req.Email) {
		fields["email"] = "Enter a valid email address."
	}
	if req.Name == "" {
		fields["name"] = "Enter your name."
	} else if utf8.RuneCountInString(req.Name) > maxNameLen {
		fields["name"] = fmt.Sprintf("Use at most %d characters.", maxNameLen)
	}
	if p := PasswordProblem(req.Password, req.Email); p != "" {
		fields["password"] = p
	}
	if len(fields) > 0 {
		return httpx.Validation(fields)
	}
	hash, err := HashPassword(req.Password)
	if err != nil {
		return err
	}
	u, err := h.q.CreateUser(c.Request().Context(), db.CreateUserParams{Email: req.Email, Name: req.Name, PasswordHash: &hash})
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		return httpx.New(http.StatusConflict, "email_taken",
			"An account with this email already exists. Sign in, or reset your password.").WithFields(
			map[string]string{"email": "An account with this email already exists."})
	}
	if err != nil {
		return fmt.Errorf("create user: %w", err)
	}
	return h.signedIn(c, http.StatusCreated, u)
}

type loginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func errBadCredentials() error {
	return httpx.New(http.StatusUnauthorized, "invalid_credentials", "Email or password is incorrect.")
}

func errLocked(until time.Time, now time.Time) error {
	mins := int(until.Sub(now).Round(time.Minute) / time.Minute)
	if mins < 1 {
		mins = 1
	}
	return httpx.New(http.StatusTooManyRequests, "account_locked",
		fmt.Sprintf("Too many wrong passwords. Try again in %d minute(s), or reset your password.", mins))
}

func (h *handler) login(c echo.Context) error {
	var req loginRequest
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	req.Email = normalizeEmail(req.Email)
	if req.Email == "" || req.Password == "" || utf8.RuneCountInString(req.Password) > MaxPasswordLen {
		return errBadCredentials()
	}
	ctx := c.Request().Context()
	now := h.now()
	u, err := h.q.GetUserByEmail(ctx, req.Email)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && u.PasswordHash == nil) {
		_, _ = VerifyPassword(dummyHash, req.Password) // same cost as a real check
		return errBadCredentials()
	}
	if err != nil {
		return fmt.Errorf("get user: %w", err)
	}
	if u.LockedUntil != nil && u.LockedUntil.After(now) {
		return errLocked(*u.LockedUntil, now)
	}
	ok, err := VerifyPassword(*u.PasswordHash, req.Password)
	if err != nil {
		return fmt.Errorf("verify password: %w", err)
	}
	if !ok {
		row, err := h.q.RecordFailedLogin(ctx, db.RecordFailedLoginParams{
			ID: u.ID, MaxFailures: maxFailedLogins, LockUntil: now.Add(lockoutFor),
		})
		if err != nil {
			return fmt.Errorf("record failed login: %w", err)
		}
		if row.LockedUntil != nil && row.LockedUntil.After(now) {
			return errLocked(*row.LockedUntil, now)
		}
		return errBadCredentials()
	}
	if err := h.q.ResetFailedLogins(ctx, u.ID); err != nil {
		return fmt.Errorf("reset failed logins: %w", err)
	}
	return h.signedIn(c, http.StatusOK, u)
}

func (h *handler) logout(c echo.Context) error {
	if err := h.sess.End(c); err != nil {
		return err
	}
	return c.NoContent(http.StatusNoContent)
}

// ── Account ─────────────────────────────────────────────────────────

func (h *handler) me(c echo.Context) error {
	u, _ := CurrentUser(c)
	me, err := h.buildMe(c.Request().Context(), u)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, me)
}

func (h *handler) updateMe(c echo.Context) error {
	var req struct {
		Name string `json:"name"`
	}
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" || utf8.RuneCountInString(req.Name) > maxNameLen {
		return httpx.Validation(map[string]string{"name": fmt.Sprintf("Enter a name of 1–%d characters.", maxNameLen)})
	}
	id, _ := UserID(c)
	u, err := h.q.UpdateUserName(c.Request().Context(), db.UpdateUserNameParams{ID: id, Name: req.Name})
	if err != nil {
		return fmt.Errorf("update name: %w", err)
	}
	me, err := h.buildMe(c.Request().Context(), u)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, me)
}

// changePassword needs the current password and signs out every other session.
func (h *handler) changePassword(c echo.Context) error {
	var req struct {
		CurrentPassword string `json:"current_password"`
		NewPassword     string `json:"new_password"`
	}
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	u, _ := CurrentUser(c)
	ctx := c.Request().Context()
	if u.PasswordHash == nil {
		return httpx.Validation(map[string]string{"current_password": "This account has no password yet. Use “Forgot password”."})
	}
	if utf8.RuneCountInString(req.CurrentPassword) > MaxPasswordLen {
		return httpx.Validation(map[string]string{"current_password": "Current password is incorrect."})
	}
	ok, err := VerifyPassword(*u.PasswordHash, req.CurrentPassword)
	if err != nil {
		return fmt.Errorf("verify password: %w", err)
	}
	if !ok {
		return httpx.Validation(map[string]string{"current_password": "Current password is incorrect."})
	}
	if p := PasswordProblem(req.NewPassword, u.Email); p != "" {
		return httpx.Validation(map[string]string{"new_password": p})
	}
	hash, err := HashPassword(req.NewPassword)
	if err != nil {
		return err
	}
	tx, err := h.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := h.q.WithTx(tx)
	if err := q.SetUserPassword(ctx, db.SetUserPasswordParams{ID: u.ID, PasswordHash: &hash}); err != nil {
		return fmt.Errorf("set password: %w", err)
	}
	if err := q.DeleteUserSessions(ctx, db.DeleteUserSessionsParams{UserID: u.ID, Keep: sessionHash(c)}); err != nil {
		return fmt.Errorf("end other sessions: %w", err)
	}
	if err := q.RevokePasswordTokens(ctx, u.ID); err != nil {
		return fmt.Errorf("revoke tokens: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}
	return c.NoContent(http.StatusNoContent)
}

// ── Forgotten password ──────────────────────────────────────────────

// forgotPassword always answers 204, so it does not reveal which emails have
// accounts. A link is emailed only to existing accounts.
func (h *handler) forgotPassword(c echo.Context) error {
	var req struct {
		Email string `json:"email"`
	}
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	req.Email = normalizeEmail(req.Email)
	if !httpx.ValidEmail(req.Email) {
		return httpx.Validation(map[string]string{"email": "Enter a valid email address."})
	}
	ctx := c.Request().Context()
	u, err := h.q.GetUserByEmail(ctx, req.Email)
	if errors.Is(err, pgx.ErrNoRows) {
		return c.NoContent(http.StatusNoContent)
	}
	if err != nil {
		return fmt.Errorf("get user: %w", err)
	}
	if err := EnqueuePasswordEmail(ctx, h.q, PasswordEmailPayload{UserID: u.ID, Purpose: PurposeReset}); err != nil {
		return err
	}
	return c.NoContent(http.StatusNoContent)
}

// resetPassword sets a new password from a one-time link, signs the user out
// everywhere else and signs them in here.
func (h *handler) resetPassword(c echo.Context) error {
	var req struct {
		Token    string `json:"token"`
		Password string `json:"password"`
	}
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	ctx := c.Request().Context()
	invalid := httpx.New(http.StatusGone, "link_invalid", "This link has expired or was already used. Ask for a new one.")
	if req.Token == "" || len(req.Token) > 100 {
		return invalid
	}
	tx, err := h.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := h.q.WithTx(tx)
	tok, err := q.UsePasswordToken(ctx, hashToken(req.Token))
	if errors.Is(err, pgx.ErrNoRows) {
		return invalid
	}
	if err != nil {
		return fmt.Errorf("use token: %w", err)
	}
	u, err := q.GetUserByID(ctx, tok.UserID)
	if err != nil {
		return fmt.Errorf("get user: %w", err)
	}
	if p := PasswordProblem(req.Password, u.Email); p != "" {
		return httpx.Validation(map[string]string{"password": p}) // rolls back: the link stays usable
	}
	hash, err := HashPassword(req.Password)
	if err != nil {
		return err
	}
	if err := q.SetUserPassword(ctx, db.SetUserPasswordParams{ID: u.ID, PasswordHash: &hash}); err != nil {
		return fmt.Errorf("set password: %w", err)
	}
	if err := q.DeleteUserSessions(ctx, db.DeleteUserSessionsParams{UserID: u.ID, Keep: []byte{}}); err != nil {
		return fmt.Errorf("end sessions: %w", err)
	}
	if err := q.RevokePasswordTokens(ctx, u.ID); err != nil {
		return fmt.Errorf("revoke tokens: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}
	return h.signedIn(c, http.StatusOK, u)
}

// ── Password emails (outbox) ────────────────────────────────────────

// TopicPasswordEmail asks the worker to email a one-time password link.
const TopicPasswordEmail = "email.password_link"

const (
	PurposeReset  = "reset"
	PurposeInvite = "invite"

	resetTTL  = time.Hour
	inviteTTL = 7 * 24 * time.Hour
)

// PasswordEmailPayload is the outbox payload of TopicPasswordEmail. The link
// itself is created by the worker when it sends, so no usable secret ever
// sits in the outbox.
type PasswordEmailPayload struct {
	UserID  uuid.UUID `json:"user_id"`
	Purpose string    `json:"purpose"`
	OrgName string    `json:"org_name,omitempty"` // invite: the organization joined
}

// EnqueuePasswordEmail writes the outbox row; q may be bound to a transaction.
func EnqueuePasswordEmail(ctx context.Context, q *db.Queries, p PasswordEmailPayload) error {
	b, err := json.Marshal(p)
	if err != nil {
		return fmt.Errorf("encode password email: %w", err)
	}
	if err := q.EnqueueOutbox(ctx, db.EnqueueOutboxParams{Topic: TopicPasswordEmail, Payload: b}); err != nil {
		return fmt.Errorf("enqueue password email: %w", err)
	}
	return nil
}

// NewPasswordLink stores a fresh one-time token for userID and returns the raw
// token for the emailed link.
func NewPasswordLink(ctx context.Context, q *db.Queries, userID uuid.UUID, purpose string, now time.Time) (string, error) {
	ttl := resetTTL
	if purpose == PurposeInvite {
		ttl = inviteTTL
	}
	raw, hash, err := newToken()
	if err != nil {
		return "", err
	}
	if err := q.CreatePasswordToken(ctx, db.CreatePasswordTokenParams{
		TokenHash: hash, UserID: userID, Purpose: purpose, ExpiresAt: now.Add(ttl),
	}); err != nil {
		return "", fmt.Errorf("create password token: %w", err)
	}
	return raw, nil
}
