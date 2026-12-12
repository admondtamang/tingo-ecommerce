package httpx_test

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/labstack/echo/v4"
)

func ctx(query string) echo.Context {
	return echo.New().NewContext(httptest.NewRequest(http.MethodGet, "/x?"+query, nil), httptest.NewRecorder())
}

func TestParseList(t *testing.T) {
	spec := httpx.ListSpec{Sorts: []string{"created_at", "total"}, DefaultSort: "-created_at"}

	l, err := httpx.ParseList(ctx(""), spec)
	if err != nil || l.Page != 1 || l.PerPage != 25 || l.Sort != "-created_at" || l.Q != nil || l.Offset() != 0 {
		t.Fatalf("defaults = %+v, %v", l, err)
	}
	l, err = httpx.ParseList(ctx("page=3&per_page=500&sort=total&q=+50%25_off%5C+"), spec)
	if err != nil || l.Page != 3 || l.PerPage != httpx.MaxPerPage || l.Sort != "total" || l.Offset() != 200 {
		t.Fatalf("parsed = %+v, %v", l, err)
	}
	if *l.Q != `50\%\_off\\` || l.RawQ != `50%_off\` {
		t.Fatalf("q = %q raw %q", *l.Q, l.RawQ)
	}
	if l, _ := httpx.ParseList(ctx("sort=-total"), spec); l.Sort != "-total" {
		t.Fatalf("desc sort = %q", l.Sort)
	}

	_, err = httpx.ParseList(ctx("page=0&per_page=x&sort=password"), spec)
	var apiErr *httpx.Error
	if !errors.As(err, &apiErr) || apiErr.Status != 422 || apiErr.Fields["page"] == "" || apiErr.Fields["per_page"] == "" || apiErr.Fields["sort"] == "" {
		t.Fatalf("bad params err = %+v", err)
	}
	long := make([]byte, httpx.MaxQueryLen+1)
	for i := range long {
		long[i] = 'a'
	}
	if _, err := httpx.ParseList(ctx("q="+string(long)), spec); !errors.As(err, &apiErr) || apiErr.Fields["q"] == "" {
		t.Fatalf("long q err = %v", err)
	}
}

func TestTypedParams(t *testing.T) {
	fields := map[string]string{}
	c := ctx("status=pending&bad=lost&id=nope&on=true&from=2026-12-01&to=2026-12-31&when=yesterday")
	if s := httpx.EnumParam(c, "status", []string{"pending"}, fields); s == nil || *s != "pending" {
		t.Fatal("enum")
	}
	httpx.EnumParam(c, "bad", []string{"pending"}, fields)
	httpx.UUIDParam(c, "id", fields)
	if b := httpx.BoolParam(c, "on", fields); b == nil || !*b {
		t.Fatal("bool")
	}
	from := httpx.DateParam(c, "from", false, fields)
	to := httpx.DateParam(c, "to", true, fields)
	if from == nil || to == nil || to.Sub(*from).Hours() != 31*24 {
		t.Fatalf("dates %v %v", from, to)
	}
	httpx.DateParam(c, "when", false, fields)
	if len(fields) != 3 || fields["bad"] == "" || fields["id"] == "" || fields["when"] == "" {
		t.Fatalf("fields = %v", fields)
	}
	if httpx.FieldsError(map[string]string{}) != nil || httpx.FieldsError(fields) == nil {
		t.Fatal("FieldsError")
	}
}
