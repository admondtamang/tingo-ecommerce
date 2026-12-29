package httpx

import (
	"math"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/labstack/echo/v4"
)

// Every list endpoint takes the same query parameters and answers with
// ListResponse:
//
//	page      1-based (default 1)
//	per_page  default ListSpec.PerPage, at most MaxPerPage (larger values are clamped)
//	sort      "field" (ascending) or "-field" (descending), from ListSpec.Sorts only
//	q         search text: trimmed, at most MaxQueryLen characters, LIKE wildcards escaped
//
// Queries sort with an allow-listed CASE on the returned List.Sort value and
// always end with a unique tie-breaker (id), so pages never overlap.

const (
	MaxPerPage  = 100
	MaxQueryLen = 100
)

// ListSpec is what one endpoint accepts.
type ListSpec struct {
	Sorts       []string // allowed sort fields
	DefaultSort string   // e.g. "-created_at"
	PerPage     int      // default page size (0: 25)
}

// List is a parsed list request.
type List struct {
	Page    int
	PerPage int
	Sort    string  // validated: one of the spec's fields, maybe prefixed by "-"
	Q       *string // nil when empty; already escaped for ILIKE
	RawQ    string  // what the user typed (trimmed), for echoing back
}

func (l List) Limit() int32  { return int32(l.PerPage) }
func (l List) Offset() int32 { return int32((l.Page - 1) * l.PerPage) }

// ListResponse is the envelope of every paged list.
type ListResponse[T any] struct {
	Items   []T    `json:"items"`
	Total   int64  `json:"total"`
	Page    int    `json:"page"`
	PerPage int    `json:"per_page"`
	Sort    string `json:"sort"`
}

// NewListResponse builds the envelope; items is never null in JSON.
func NewListResponse[T any](l List, items []T, total int64) ListResponse[T] {
	if items == nil {
		items = []T{}
	}
	return ListResponse[T]{Items: items, Total: total, Page: l.Page, PerPage: l.PerPage, Sort: l.Sort}
}

// ParseList reads page, per_page, sort and q. Bad values are a 422 naming the field.
func ParseList(c echo.Context, spec ListSpec) (List, error) {
	l := List{Page: 1, PerPage: spec.PerPage, Sort: spec.DefaultSort}
	if l.PerPage <= 0 {
		l.PerPage = 25
	}
	fields := map[string]string{}
	if s := c.QueryParam("page"); s != "" {
		n, err := strconv.Atoi(s)
		if err != nil || n < 1 {
			fields["page"] = "Use a whole number from 1."
		} else {
			l.Page = n
		}
	}
	if s := c.QueryParam("per_page"); s != "" {
		n, err := strconv.Atoi(s)
		if err != nil || n < 1 {
			fields["per_page"] = "Use a whole number from 1."
		} else {
			l.PerPage = min(n, MaxPerPage)
		}
	}
	if l.Page > math.MaxInt32/l.PerPage { // Offset must fit
		fields["page"] = "There is no such page."
	}
	if s := strings.TrimSpace(c.QueryParam("sort")); s != "" {
		if !slices.Contains(spec.Sorts, strings.TrimPrefix(s, "-")) {
			fields["sort"] = "Sort by one of: " + strings.Join(spec.Sorts, ", ") + "."
		} else {
			l.Sort = s
		}
	}
	if q := strings.TrimSpace(c.QueryParam("q")); q != "" {
		if utf8.RuneCountInString(q) > MaxQueryLen {
			fields["q"] = "Search for at most " + strconv.Itoa(MaxQueryLen) + " characters."
		} else {
			l.RawQ = q
			esc := EscapeLike(q)
			l.Q = &esc
		}
	}
	if len(fields) > 0 {
		return l, Validation(fields)
	}
	return l, nil
}

var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

// EscapeLike makes s match literally inside LIKE/ILIKE (Postgres's default escape is \).
func EscapeLike(s string) string { return likeEscaper.Replace(s) }

// ── Typed filters ────────────────────────────────────────────────────
// Each adds to fields (field name → message) instead of failing, so one
// response lists every bad parameter.

// EnumParam returns nil when empty; a value outside allowed is an error.
func EnumParam(c echo.Context, name string, allowed []string, fields map[string]string) *string {
	s := strings.TrimSpace(c.QueryParam(name))
	if s == "" {
		return nil
	}
	if !slices.Contains(allowed, s) {
		fields[name] = "Use one of: " + strings.Join(allowed, ", ") + "."
		return nil
	}
	return &s
}

// UUIDParam returns an invalid NullUUID when empty.
func UUIDParam(c echo.Context, name string, fields map[string]string) uuid.NullUUID {
	s := strings.TrimSpace(c.QueryParam(name))
	if s == "" {
		return uuid.NullUUID{}
	}
	id, err := uuid.Parse(s)
	if err != nil {
		fields[name] = "Invalid id."
		return uuid.NullUUID{}
	}
	return uuid.NullUUID{UUID: id, Valid: true}
}

// BoolParam reads "true"/"false"; nil when empty.
func BoolParam(c echo.Context, name string, fields map[string]string) *bool {
	s := strings.TrimSpace(c.QueryParam(name))
	if s == "" {
		return nil
	}
	b, err := strconv.ParseBool(s)
	if err != nil {
		fields[name] = "Use true or false."
		return nil
	}
	return &b
}

// DateParam reads YYYY-MM-DD as the start of that day in UTC. With endOfDay
// it returns the start of the next day, for an exclusive upper bound.
func DateParam(c echo.Context, name string, endOfDay bool, fields map[string]string) *time.Time {
	s := strings.TrimSpace(c.QueryParam(name))
	if s == "" {
		return nil
	}
	t, err := time.Parse(time.DateOnly, s)
	if err != nil {
		fields[name] = "Use a date like 2026-12-31."
		return nil
	}
	if endOfDay {
		t = t.AddDate(0, 0, 1)
	}
	return &t
}

// FieldsError is nil when fields is empty, else a 422 listing them.
func FieldsError(fields map[string]string) error {
	if len(fields) == 0 {
		return nil
	}
	return Validation(fields)
}
