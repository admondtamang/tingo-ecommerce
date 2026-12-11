package httpx_test

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/labstack/echo/v4"
)

type body struct {
	Quantity int    `json:"quantity"`
	Email    string `json:"email"`
	Address  struct {
		Line1 string `json:"line1"`
	} `json:"address"`
}

func bind(t *testing.T, raw string) (body, error) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(raw))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	c := echo.New().NewContext(req, httptest.NewRecorder())
	var b body
	return b, httpx.Bind(c, &b)
}

func TestBind(t *testing.T) {
	if b, err := bind(t, `{"quantity": 2, "email": "a@b.co"}`); err != nil || b.Quantity != 2 || b.Email != "a@b.co" {
		t.Fatalf("valid body: %+v, %v", b, err)
	}
	if _, err := bind(t, ``); err != nil {
		t.Fatalf("empty body: %v", err)
	}

	cases := []struct {
		raw, field, msg string
		status          int
	}{
		{`{"quantity": "two"}`, "quantity", "Must be a whole number.", http.StatusUnprocessableEntity},
		{`{"email": 5}`, "email", "Must be text.", http.StatusUnprocessableEntity},
		{`{"address": {"line1": true}}`, "line1", "Must be text.", http.StatusUnprocessableEntity},
		{`{"quantity": 2`, "", "", http.StatusBadRequest},
		{`"just a string"`, "", "", http.StatusBadRequest},
	}
	for _, tc := range cases {
		_, err := bind(t, tc.raw)
		var apiErr *httpx.Error
		if !errors.As(err, &apiErr) || apiErr.Status != tc.status {
			t.Fatalf("%s: got %v, want status %d", tc.raw, err, tc.status)
		}
		if tc.field != "" && apiErr.Fields[tc.field] != tc.msg {
			t.Fatalf("%s: fields = %v, want %s=%q", tc.raw, apiErr.Fields, tc.field, tc.msg)
		}
	}
}
