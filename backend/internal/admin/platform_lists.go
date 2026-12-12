package admin

import (
	"net/http"

	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/google/uuid"
	"github.com/labstack/echo/v4"
)

// Platform-wide orders and products, read-only, optionally for one vendor.
// Super admins change them through the vendor routes, which audit every change.

func vendorFilter(c echo.Context) (uuid.NullUUID, error) {
	v := c.QueryParam("vendor_id")
	if v == "" {
		return uuid.NullUUID{}, nil
	}
	id, err := uuid.Parse(v)
	if err != nil {
		return uuid.NullUUID{}, httpx.Validation(map[string]string{"vendor_id": "Invalid vendor."})
	}
	return uuid.NullUUID{UUID: id, Valid: true}, nil
}

// PlatformOrderList has the same shape as OrderList.
type PlatformOrderList struct {
	Orders []db.ListPlatformVendorOrdersRow `json:"orders"`
	Counts map[string]int32                 `json:"counts"`
}

func (h *handler) listPlatformOrders(c echo.Context) error {
	ctx := c.Request().Context()
	vendor, err := vendorFilter(c)
	if err != nil {
		return err
	}
	lq, err := parseOrderQuery(c)
	if err != nil {
		return err
	}
	rows, err := h.q.ListPlatformVendorOrders(ctx, db.ListPlatformVendorOrdersParams{
		VendorID: vendor, Status: lq.status, Q: lq.q, Lim: lq.lim, Off: lq.off,
	})
	if err != nil {
		return err
	}
	counts, err := h.q.CountPlatformVendorOrdersByStatus(ctx, vendor)
	if err != nil {
		return err
	}
	sc := make([]statusCount, len(counts))
	for i, r := range counts {
		sc[i] = statusCount{r.Status, r.N}
	}
	return c.JSON(http.StatusOK, PlatformOrderList{Orders: rows, Counts: statusCounts(sc)})
}

func (h *handler) listPlatformProducts(c echo.Context) error {
	vendor, err := vendorFilter(c)
	if err != nil {
		return err
	}
	rows, err := h.q.ListPlatformProducts(c.Request().Context(), db.ListPlatformProductsParams{
		VendorID: vendor, Status: optional(c.QueryParam("status")), Q: optional(c.QueryParam("q")),
	})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, rows)
}
