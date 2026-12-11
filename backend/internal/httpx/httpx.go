// Package httpx holds the API error format and HTTP helpers shared by all modules.
//
// Every error response has the shape of ApiError in web/lib/types.ts:
//
//	{"code": "insufficient_stock", "message": "...", "fields": {...}, "cart": {...}}
package httpx

import (
	"errors"
	"log/slog"
	"net/http"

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

func BadRequest(message string) *Error { return New(http.StatusBadRequest, "bad_request", message) }
func NotFound(message string) *Error   { return New(http.StatusNotFound, "not_found", message) }

// Validation returns a 422 with per-field messages.
func Validation(fields map[string]string) *Error {
	return &Error{Status: http.StatusUnprocessableEntity, Code: "validation_failed", Message: "Some fields need attention.", Fields: fields}
}

// Bind decodes the JSON body into v.
func Bind(c echo.Context, v any) error {
	if err := (&echo.DefaultBinder{}).BindBody(c, v); err != nil {
		return BadRequest("Request body is not valid JSON.")
	}
	return nil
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
