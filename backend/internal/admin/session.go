// Package admin serves the minimal back office: dev sign-in, vendor orders and a
// read-only product list. Every query is scoped to an organization the caller
// may access (super admins: any; others: their memberships).
package admin

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
)

const (
	CookieName = "tingo_admin"
	sessionTTL = 12 * time.Hour
)

// sessions signs and verifies the admin cookie: base64url(userID[16] | expiry[8]) "." base64url(HMAC-SHA256).
// Stateless on purpose: nothing to store, and a new secret logs everyone out.
type sessions struct {
	secret []byte
	now    func() time.Time
}

func newSessions(secret string) *sessions {
	key := []byte(secret)
	if len(key) == 0 {
		key = make([]byte, 32)
		_, _ = rand.Read(key) // never fails since Go 1.24
	}
	return &sessions{secret: key, now: time.Now}
}

func (s *sessions) sign(payload []byte) []byte {
	m := hmac.New(sha256.New, s.secret)
	m.Write(payload)
	return m.Sum(nil)
}

func (s *sessions) issue(userID uuid.UUID) (value string, expires time.Time) {
	expires = s.now().Add(sessionTTL)
	payload := make([]byte, 24)
	copy(payload, userID[:])
	binary.BigEndian.PutUint64(payload[16:], uint64(expires.Unix()))
	enc := base64.RawURLEncoding
	return enc.EncodeToString(payload) + "." + enc.EncodeToString(s.sign(payload)), expires
}

var errBadSession = errors.New("invalid session")

func (s *sessions) verify(value string) (uuid.UUID, error) {
	p, sig, ok := strings.Cut(value, ".")
	if !ok {
		return uuid.Nil, errBadSession
	}
	enc := base64.RawURLEncoding
	payload, err1 := enc.DecodeString(p)
	mac, err2 := enc.DecodeString(sig)
	if err1 != nil || err2 != nil || len(payload) != 24 || !hmac.Equal(mac, s.sign(payload)) {
		return uuid.Nil, errBadSession
	}
	if s.now().Unix() >= int64(binary.BigEndian.Uint64(payload[16:])) {
		return uuid.Nil, errBadSession
	}
	id, _ := uuid.FromBytes(payload[:16])
	return id, nil
}

func (s *sessions) cookie(value string, expires time.Time) *http.Cookie {
	return &http.Cookie{
		Name: CookieName, Value: value, Path: "/", Expires: expires,
		HttpOnly: true, SameSite: http.SameSiteLaxMode,
	}
}
