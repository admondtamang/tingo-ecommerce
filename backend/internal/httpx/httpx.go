// Package httpx holds the API error format and HTTP helpers shared by all modules.
//
// Every error response has the shape of ApiError in web/lib/types.ts:
//
//	{"code": "insufficient_stock", "message": "...", "fields": {...}, "cart": {...}}
package httpx

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/mail"
	"reflect"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/labstack/echo/v4"
)

type Error struct {
	Status  int               `json:"-"`
	Code    string            `json:"code"`
	Message string            `json:"message"`
	Fields  map[string]string `json:"fields,omitempty"`
	// Cart is set when the error concerns the cart; the client replaces its cart state with it.
	Cart any `json:"cart,omitempty"`
}

func (e *Error) Error() string { return e.Code + ": " + e.Message }

func New(status int, code, message string) *Error {
	return &Error{Status: status, Code: code, Message: message}
}

// WithFields attaches per-field messages (shown next to form inputs).
func (e *Error) WithFields(fields map[string]string) *Error {
	e.Fields = fields
	return e
}

func BadRequest(message string) *Error { return New(http.StatusBadRequest, "bad_request", message) }
func NotFound(message string) *Error   { return New(http.StatusNotFound, "not_found", message) }

// Validation returns a 422 with per-field messages.
func Validation(fields map[string]string) *Error {
	return &Error{Status: http.StatusUnprocessableEntity, Code: "validation_failed", Message: "Some fields need attention.", Fields: fields}
}

// Bind decodes the JSON body into v. An empty body leaves v unchanged.
// A field of the wrong type is a 422 naming that field (its last path
// segment, matching the flat keys forms use); broken JSON is a 400.
func Bind(c echo.Context, v any) error {
	err := json.NewDecoder(c.Request().Body).Decode(v)
	if err == nil || errors.Is(err, io.EOF) {
		return nil
	}
	var typeErr *json.UnmarshalTypeError
	if errors.As(err, &typeErr) && typeErr.Field != "" {
		field := typeErr.Field[strings.LastIndex(typeErr.Field, ".")+1:]
		return Validation(map[string]string{field: fmt.Sprintf("Must be %s.", describe(typeErr.Type))})
	}
	return BadRequest("Request body is not valid JSON.")
}

func describe(t reflect.Type) string {
	for t.Kind() == reflect.Pointer {
		t = t.Elem()
	}
	switch t.Kind() {
	case reflect.String:
		return "text"
	case reflect.Bool:
		return "true or false"
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64,
		reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64:
		return "a whole number"
	case reflect.Float32, reflect.Float64:
		return "a number"
	case reflect.Slice, reflect.Array:
		return "a list"
	case reflect.Struct, reflect.Map:
		return "an object"
	}
	return "a valid value"
}

// ErrorHandler renders every error in the API error format.
func ErrorHandler(log *slog.Logger) echo.HTTPErrorHandler {
	return func(err error, c echo.Context) {
		if c.Response().Committed {
			return
		}
		var apiErr *Error
		var httpErr *echo.HTTPError
		switch {
		case errors.As(err, &apiErr):
		case errors.Is(err, pgx.ErrNoRows):
			apiErr = NotFound("Not found.")
		case errors.As(err, &httpErr):
			apiErr = New(httpErr.Code, http.StatusText(httpErr.Code), http.StatusText(httpErr.Code))
			if httpErr.Code == http.StatusNotFound {
				apiErr.Code = "not_found"
			}
		default:
			log.Error("unhandled error", "err", err, "method", c.Request().Method, "path", c.Path())
			apiErr = New(http.StatusInternalServerError, "internal", "Something went wrong. Please try again.")
		}
		_ = c.JSON(apiErr.Status, apiErr)
	}
}

// ValidEmail accepts a bare address (no display name) with a dotted domain.
func ValidEmail(s string) bool {
	a, err := mail.ParseAddress(s)
	return err == nil && a.Address == s && a.Name == "" && strings.Contains(s[strings.LastIndex(s, "@")+1:], ".")
}
