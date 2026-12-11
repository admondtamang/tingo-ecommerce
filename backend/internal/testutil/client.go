package testutil

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// Client drives an http.Handler like a browser would: it keeps the cookies
// the server sets and sends them back. Headers are sent on every request.
type Client struct {
	T       testing.TB
	H       http.Handler
	Headers map[string]string
	cookies map[string]*http.Cookie
}

func NewClient(t testing.TB, h http.Handler) *Client {
	return &Client{T: t, H: h, Headers: map[string]string{}, cookies: map[string]*http.Cookie{}}
}

type Resp struct {
	Code    int
	Body    []byte
	Headers http.Header
}

// Do sends a JSON request; body may be nil. Extra headers come in name/value pairs.
func (c *Client) Do(method, path string, body any, headers ...string) Resp {
	c.T.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			c.T.Fatal(err)
		}
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	for k, v := range c.Headers {
		req.Header.Set(k, v)
	}
	for i := 0; i+1 < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	for _, ck := range c.cookies {
		req.AddCookie(ck)
	}
	rec := httptest.NewRecorder()
	c.H.ServeHTTP(rec, req)
	for _, ck := range rec.Result().Cookies() {
		if ck.Value == "" || (!ck.Expires.IsZero() && ck.Expires.Before(time.Now())) {
			delete(c.cookies, ck.Name)
		} else {
			c.cookies[ck.Name] = ck
		}
	}
	return Resp{rec.Code, rec.Body.Bytes(), rec.Header()}
}

// Cookie returns the value of a cookie the client holds ("" if none).
func (c *Client) Cookie(name string) string {
	if ck := c.cookies[name]; ck != nil {
		return ck.Value
	}
	return ""
}

// SetCookie makes the client send a cookie (e.g. a stolen or forged one).
func (c *Client) SetCookie(name, value string) {
	c.cookies[name] = &http.Cookie{Name: name, Value: value}
}

func Decode[T any](t testing.TB, r Resp) T {
	t.Helper()
	var v T
	if err := json.Unmarshal(r.Body, &v); err != nil {
		t.Fatalf("decode %s: %v", r.Body, err)
	}
	return v
}

func Expect(t testing.TB, r Resp, code int) {
	t.Helper()
	if r.Code != code {
		t.Fatalf("status %d, want %d: %s", r.Code, code, r.Body)
	}
}

// ErrorCode returns the "code" of an API error body.
func ErrorCode(t testing.TB, r Resp) string {
	t.Helper()
	return Decode[struct {
		Code string `json:"code"`
	}](t, r).Code
}

// Fields returns the per-field messages of a 422.
func Fields(t testing.TB, r Resp) map[string]string {
	t.Helper()
	return Decode[struct {
		Fields map[string]string `json:"fields"`
	}](t, r).Fields
}
