package admin

import (
	"net/http"
	"strconv"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/labstack/echo/v4"
)

// Every admin list: httpx.ParseList (page, per_page, sort, q) plus typed
// filters, answered with httpx.ListResponse. Sort fields are allow-listed
// here and matched by a CASE in the query, which ends in a unique tie-breaker.

var (
	orderStatuses   = []string{StatusPending, StatusOutForDelivery, StatusCollected, StatusCancelled}
	productStatuses = []string{"draft", "active", "archived"}
	auditActions    = []string{auditStart, auditExit, auditRequest}

	orderSpec   = httpx.ListSpec{Sorts: []string{"created_at", "total", "number", "customer"}, DefaultSort: "-created_at"}
	productSpec = httpx.ListSpec{Sorts: []string{"updated_at", "title", "price", "stock"}, DefaultSort: "-updated_at"}
	orgSpec     = httpx.ListSpec{Sorts: []string{"name", "created_at"}, DefaultSort: "name"}
	vendorSpec  = httpx.ListSpec{Sorts: []string{"name", "org", "products", "created_at"}, DefaultSort: "org"}
	couponSpec  = httpx.ListSpec{Sorts: []string{"code", "used", "expires_at", "created_at"}, DefaultSort: "-created_at"}
	userSpec    = httpx.ListSpec{Sorts: []string{"email", "name", "created_at"}, DefaultSort: "email"}
)

func pgBool(b *bool) pgtype.Bool {
	if b == nil {
		return pgtype.Bool{}
	}
	return pgtype.Bool{Bool: *b, Valid: true}
}

// ── Orders ───────────────────────────────────────────────────────────

// OrderList is a page of vendor orders plus per-status counts for the
// current search and dates (the status filter itself does not narrow them).
type OrderList[T any] struct {
	httpx.ListResponse[T]
	Counts map[string]int32 `json:"counts"`
}

type orderQuery struct {
	list     httpx.List
	status   *string
	from, to *time.Time
}

func parseOrderQuery(c echo.Context, fields map[string]string) (orderQuery, error) {
	l, err := httpx.ParseList(c, orderSpec)
	if err != nil {
		return orderQuery{}, err
	}
	o := orderQuery{
		list:   l,
		status: httpx.EnumParam(c, "status", orderStatuses, fields),
		from:   httpx.DateParam(c, "from", false, fields),
		to:     httpx.DateParam(c, "to", true, fields),
	}
	return o, httpx.FieldsError(fields)
}

func (h *handler) listOrders(c echo.Context) error {
	ctx := c.Request().Context()
	vendorID := currentVendor(c).ID
	o, err := parseOrderQuery(c, map[string]string{})
	if err != nil {
		return err
	}
	rows, err := h.q.ListAdminVendorOrders(ctx, db.ListAdminVendorOrdersParams{
		VendorID: vendorID, Status: o.status, Q: o.list.Q, Phone: phoneKey(o.list.RawQ), CreatedFrom: o.from, CreatedTo: o.to,
		Sort: o.list.Sort, Lim: o.list.Limit(), Off: o.list.Offset(),
	})
	if err != nil {
		return err
	}
	total, err := h.q.CountAdminVendorOrders(ctx, db.CountAdminVendorOrdersParams{
		VendorID: vendorID, Status: o.status, Q: o.list.Q, Phone: phoneKey(o.list.RawQ), CreatedFrom: o.from, CreatedTo: o.to,
	})
	if err != nil {
		return err
	}
	counts, err := h.q.CountAdminVendorOrdersByStatus(ctx, db.CountAdminVendorOrdersByStatusParams{
		VendorID: vendorID, Q: o.list.Q, Phone: phoneKey(o.list.RawQ), CreatedFrom: o.from, CreatedTo: o.to,
	})
	if err != nil {
		return err
	}
	sc := make([]statusCount, len(counts))
	for i, r := range counts {
		sc[i] = statusCount{r.Status, r.N}
	}
	return c.JSON(http.StatusOK, OrderList[db.ListAdminVendorOrdersRow]{
		ListResponse: httpx.NewListResponse(o.list, rows, total), Counts: statusCounts(sc),
	})
}

func (h *handler) listPlatformOrders(c echo.Context) error {
	ctx := c.Request().Context()
	fields := map[string]string{}
	vendor := httpx.UUIDParam(c, "vendor_id", fields)
	o, err := parseOrderQuery(c, fields)
	if err != nil {
		return err
	}
	rows, err := h.q.ListPlatformVendorOrders(ctx, db.ListPlatformVendorOrdersParams{
		VendorID: vendor, Status: o.status, Q: o.list.Q, Phone: phoneKey(o.list.RawQ), CreatedFrom: o.from, CreatedTo: o.to,
		Sort: o.list.Sort, Lim: o.list.Limit(), Off: o.list.Offset(),
	})
	if err != nil {
		return err
	}
	total, err := h.q.CountPlatformVendorOrders(ctx, db.CountPlatformVendorOrdersParams{
		VendorID: vendor, Status: o.status, Q: o.list.Q, Phone: phoneKey(o.list.RawQ), CreatedFrom: o.from, CreatedTo: o.to,
	})
	if err != nil {
		return err
	}
	counts, err := h.q.CountPlatformVendorOrdersByStatus(ctx, db.CountPlatformVendorOrdersByStatusParams{
		VendorID: vendor, Q: o.list.Q, Phone: phoneKey(o.list.RawQ), CreatedFrom: o.from, CreatedTo: o.to,
	})
	if err != nil {
		return err
	}
	sc := make([]statusCount, len(counts))
	for i, r := range counts {
		sc[i] = statusCount{r.Status, r.N}
	}
	return c.JSON(http.StatusOK, OrderList[db.ListPlatformVendorOrdersRow]{
		ListResponse: httpx.NewListResponse(o.list, rows, total), Counts: statusCounts(sc),
	})
}

// ── Products ─────────────────────────────────────────────────────────

func (h *handler) listProducts(c echo.Context) error {
	ctx := c.Request().Context()
	l, err := httpx.ParseList(c, productSpec)
	if err != nil {
		return err
	}
	fields := map[string]string{}
	status := httpx.EnumParam(c, "status", productStatuses, fields)
	category := httpx.UUIDParam(c, "category_id", fields)
	if err := httpx.FieldsError(fields); err != nil {
		return err
	}
	vendorID := currentVendor(c).ID
	rows, err := h.q.ListAdminProducts(ctx, db.ListAdminProductsParams{
		VendorID: vendorID, Status: status, Q: l.Q, CategoryID: category,
		Sort: l.Sort, Lim: l.Limit(), Off: l.Offset(),
	})
	if err != nil {
		return err
	}
	total, err := h.q.CountAdminProducts(ctx, db.CountAdminProductsParams{
		VendorID: vendorID, Status: status, Q: l.Q, CategoryID: category,
	})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, httpx.NewListResponse(l, rows, total))
}

func (h *handler) listPlatformProducts(c echo.Context) error {
	ctx := c.Request().Context()
	l, err := httpx.ParseList(c, productSpec)
	if err != nil {
		return err
	}
	fields := map[string]string{}
	vendor := httpx.UUIDParam(c, "vendor_id", fields)
	status := httpx.EnumParam(c, "status", productStatuses, fields)
	category := httpx.UUIDParam(c, "category_id", fields)
	if err := httpx.FieldsError(fields); err != nil {
		return err
	}
	rows, err := h.q.ListPlatformProducts(ctx, db.ListPlatformProductsParams{
		VendorID: vendor, Status: status, Q: l.Q, CategoryID: category,
		Sort: l.Sort, Lim: l.Limit(), Off: l.Offset(),
	})
	if err != nil {
		return err
	}
	total, err := h.q.CountPlatformProducts(ctx, db.CountPlatformProductsParams{
		VendorID: vendor, Status: status, Q: l.Q, CategoryID: category,
	})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, httpx.NewListResponse(l, rows, total))
}

// ── Platform: organizations, vendors, coupons, users ──────────────────

func (h *handler) listOrgs(c echo.Context) error {
	ctx := c.Request().Context()
	l, err := httpx.ParseList(c, orgSpec)
	if err != nil {
		return err
	}
	rows, err := h.q.ListOrganizations(ctx, db.ListOrganizationsParams{Q: l.Q, Sort: l.Sort, Lim: l.Limit(), Off: l.Offset()})
	if err != nil {
		return err
	}
	total, err := h.q.CountOrganizations(ctx, l.Q)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, httpx.NewListResponse(l, rows, total))
}

func (h *handler) listAllVendors(c echo.Context) error {
	ctx := c.Request().Context()
	l, err := httpx.ParseList(c, vendorSpec)
	if err != nil {
		return err
	}
	fields := map[string]string{}
	org := httpx.UUIDParam(c, "org_id", fields)
	active := pgBool(httpx.BoolParam(c, "active", fields))
	if err := httpx.FieldsError(fields); err != nil {
		return err
	}
	rows, err := h.q.ListAllVendors(ctx, db.ListAllVendorsParams{
		Q: l.Q, OrgID: org, Active: active, Sort: l.Sort, Lim: l.Limit(), Off: l.Offset(),
	})
	if err != nil {
		return err
	}
	total, err := h.q.CountAllVendors(ctx, db.CountAllVendorsParams{Q: l.Q, OrgID: org, Active: active})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, httpx.NewListResponse(l, rows, total))
}

func (h *handler) listCoupons(c echo.Context) error {
	ctx := c.Request().Context()
	l, err := httpx.ParseList(c, couponSpec)
	if err != nil {
		return err
	}
	fields := map[string]string{}
	active := pgBool(httpx.BoolParam(c, "active", fields))
	if err := httpx.FieldsError(fields); err != nil {
		return err
	}
	rows, err := h.q.ListCoupons(ctx, db.ListCouponsParams{Q: l.Q, Active: active, Sort: l.Sort, Lim: l.Limit(), Off: l.Offset()})
	if err != nil {
		return err
	}
	total, err := h.q.CountCoupons(ctx, db.CountCouponsParams{Q: l.Q, Active: active})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, httpx.NewListResponse(l, rows, total))
}

func (h *handler) listUsers(c echo.Context) error {
	ctx := c.Request().Context()
	l, err := httpx.ParseList(c, userSpec)
	if err != nil {
		return err
	}
	fields := map[string]string{}
	kind := httpx.EnumParam(c, "kind", []string{"admin", "customer", "super_admin"}, fields)
	if err := httpx.FieldsError(fields); err != nil {
		return err
	}
	k := ""
	if kind != nil {
		k = *kind
	}
	rows, err := h.q.ListPlatformUsers(ctx, db.ListPlatformUsersParams{Q: l.Q, Kind: k, Sort: l.Sort, Lim: l.Limit(), Off: l.Offset()})
	if err != nil {
		return err
	}
	total, err := h.q.CountPlatformUsers(ctx, db.CountPlatformUsersParams{Q: l.Q, Kind: k})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, httpx.NewListResponse(l, rows, total))
}

// ── Audit feed (keyset) ──────────────────────────────────────────────

// AuditPage is one page of the audit feed, newest first. NextCursor is the
// before_id for the next page, or null at the end.
type AuditPage struct {
	Items      []db.ListAuditRow `json:"items"`
	NextCursor *string           `json:"next_cursor"`
}

const auditPageSize = 50

func (h *handler) listAudit(c echo.Context) error {
	fields := map[string]string{}
	p := db.ListAuditParams{
		VendorID:    httpx.UUIDParam(c, "vendor_id", fields),
		Action:      httpx.EnumParam(c, "action", auditActions, fields),
		Failed:      pgBool(httpx.BoolParam(c, "failed", fields)),
		CreatedFrom: httpx.DateParam(c, "from", false, fields),
		CreatedTo:   httpx.DateParam(c, "to", true, fields),
		Lim:         auditPageSize + 1, // one extra row tells whether there is a next page
	}
	if s := c.QueryParam("cursor"); s != "" {
		id, err := strconv.ParseInt(s, 10, 64)
		if err != nil || id < 1 {
			fields["cursor"] = "Invalid cursor."
		} else {
			p.BeforeID = &id
		}
	}
	l, err := httpx.ParseList(c, httpx.ListSpec{}) // only q: the actor's email
	if err != nil {
		return err
	}
	p.Actor = l.Q
	if err := httpx.FieldsError(fields); err != nil {
		return err
	}
	rows, err := h.q.ListAudit(c.Request().Context(), p)
	if err != nil {
		return err
	}
	page := AuditPage{Items: rows}
	if len(rows) > auditPageSize {
		page.Items = rows[:auditPageSize]
		next := strconv.FormatInt(page.Items[auditPageSize-1].ID, 10)
		page.NextCursor = &next
	}
	return c.JSON(http.StatusOK, page)
}
