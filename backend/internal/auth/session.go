package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/labstack/echo/v4"
)

const (
	// CookieName holds the session token (HttpOnly; one session for store and admin).
	CookieName = "tingo_session"
	// SessionTTL is how long a session lives without use. Each use in the second
	// half of that window extends it, so active users stay signed in.
	SessionTTL = 30 * 24 * time.Hour
)

const (
	ctxUser  = "auth.user"
	ctxToken = "auth.token_hash"
)

// newToken returns a random opaque token and its SHA-256 (the only part stored).
func newToken() (raw string, hash []byte, err error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", nil, fmt.Errorf("auth token: %w", err)
	}
	raw = base64.RawURLEncoding.EncodeToString(b)
	return raw, hashToken(raw), nil
}

func hashToken(raw string) []byte {
	sum := sha256.Sum256([]byte(raw))
	return sum[:]
}

// Sessions issues and reads session cookies backed by the sessions table.
type Sessions struct {
	q      *db.Queries
	secure bool
	now    func() time.Time
}

// NewSessions marks cookies Secure when the store is served over https.
func NewSessions(q *db.Queries, storeURL string) *Sessions {
	u, err := url.Parse(storeURL)
	return &Sessions{q: q, secure: err == nil && u.Scheme == "https", now: time.Now}
}

func (s *Sessions) cookie(value string, expires time.Time) *http.Cookie {
	return &http.Cookie{
		Name: CookieName, Value: value, Path: "/", Expires: expires,
		HttpOnly: true, Secure: s.secure, SameSite: http.SameSiteLaxMode,
	}
}

// Issue starts a session for userID and sets its cookie. q may be bound to a
// transaction. Any session already on the request is ended first, so signing
// in never keeps a session id that existed before (session fixation).
func (s *Sessions) Issue(ctx context.Context, q *db.Queries, c echo.Context, userID uuid.UUID) error {
	if ck, err := c.Cookie(CookieName); err == nil && ck.Value != "" {
		if err := q.DeleteSession(ctx, hashToken(ck.Value)); err != nil {
			return fmt.Errorf("end old session: %w", err)
		}
	}
	raw, hash, err := newToken()
	if err != nil {
		return err
	}
	exp := s.now().Add(SessionTTL)
	if err := q.CreateSession(ctx, db.CreateSessionParams{TokenHash: hash, UserID: userID, ExpiresAt: exp}); err != nil {
		return fmt.Errorf("create session: %w", err)
	}
	c.SetCookie(s.cookie(raw, exp))
	c.Set(ctxToken, hash)
	return nil
}

// End deletes the request's session (if any) and clears the cookie.
func (s *Sessions) End(c echo.Context) error {
	if ck, err := c.Cookie(CookieName); err == nil && ck.Value != "" {
		if err := s.q.DeleteSession(c.Request().Context(), hashToken(ck.Value)); err != nil {
			return fmt.Errorf("delete session: %w", err)
		}
	}
	c.SetCookie(s.cookie("", time.Unix(0, 0)))
	return nil
}

// Middleware loads the signed-in user, if any, for every request. An unknown
// or expired cookie is cleared; the request carries on as signed out.
func (s *Sessions) Middleware(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		ck, err := c.Cookie(CookieName)
		if err != nil || ck.Value == "" {
			return next(c)
		}
		ctx := c.Request().Context()
		hash := hashToken(ck.Value)
		row, err := s.q.GetSessionUser(ctx, hash)
		if errors.Is(err, pgx.ErrNoRows) {
			c.SetCookie(s.cookie("", time.Unix(0, 0)))
			return next(c)
		}
		if err != nil {
			return fmt.Errorf("load session: %w", err)
		}
		if now := s.now(); row.SessionExpiresAt.Sub(now) < SessionTTL/2 {
			exp := now.Add(SessionTTL)
			if err := s.q.ExtendSession(ctx, db.ExtendSessionParams{TokenHash: hash, ExpiresAt: exp}); err != nil {
				return fmt.Errorf("extend session: %w", err)
			}
			c.SetCookie(s.cookie(ck.Value, exp))
		}
		c.Set(ctxUser, row.User)
		c.Set(ctxToken, hash)
		return next(c)
	}
}

// CurrentUser returns the signed-in user of this request.
func CurrentUser(c echo.Context) (db.User, bool) {
	u, ok := c.Get(ctxUser).(db.User)
	return u, ok
}

// UserID returns the signed-in user's id.
func UserID(c echo.Context) (uuid.UUID, bool) {
	u, ok := CurrentUser(c)
	return u.ID, ok
}

func sessionHash(c echo.Context) []byte {
	h, _ := c.Get(ctxToken).([]byte)
	return h
}

// Unauthorized is the 401 every protected route answers when signed out.
func Unauthorized() error {
	return httpx.New(http.StatusUnauthorized, "unauthorized", "Please sign in.")
}

// RequireUser rejects signed-out requests with 401.
func RequireUser(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		if _, ok := CurrentUser(c); !ok {
			return Unauthorized()
		}
		return next(c)
	}
}
