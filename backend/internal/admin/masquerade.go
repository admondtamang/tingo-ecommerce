package admin

import (
	"errors"
	"net/http"

	"github.com/admondtamang/simple-ecommerce/backend/internal/auth"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/labstack/echo/v4"
)

// Masquerade: a super admin acts as one vendor, with owner rights in it, to
// use the vendor screens. The state lives on the server session (see
// auth.Sessions.StartActing) and lasts at most auth.ActingTTL. While acting,
// the platform screens are closed, and start, exit and every change request
// are written to admin_audit.

const (
	auditStart   = "act.start"
	auditExit    = "act.exit"
	auditRequest = "request"
)

func (h *handler) audit(c echo.Context, vendorID uuid.UUID, action string, status int) {
	u := currentUser(c)
	r := c.Request()
	err := h.q.InsertAudit(r.Context(), db.InsertAuditParams{
		ActorID: uuid.NullUUID{UUID: u.ID, Valid: true}, ActorEmail: u.Email,
		ActingVendorID: uuid.NullUUID{UUID: vendorID, Valid: true}, Action: action,
		Method: r.Method, Path: r.URL.Path, Route: c.Path(), Status: int32(status),
	})
	if err != nil {
		h.log.Error("audit write failed", "err", err, "action", action, "path", r.URL.Path)
	}
}

// auditActing records every non-GET request made while acting, with the
// status it ended with, whether it succeeded or not.
func (h *handler) auditActing(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) error {
		a, acting := auth.CurrentActing(c)
		m := c.Request().Method
		if !acting || m == http.MethodGet || m == http.MethodHead || m == http.MethodOptions {
			return next(c)
		}
		err := next(c)
		if a2, still := auth.CurrentActing(c); !still || a2 != a {
			return err // start/exit write their own rows
		}
		h.audit(c, a.VendorID, auditRequest, statusOf(c, err))
		return err
	}
}

// statusOf is the status a request answers with: the handler's error decides
// it when there is one (the error handler writes the response later).
func statusOf(c echo.Context, err error) int {
	if err == nil {
		return c.Response().Status
	}
	var apiErr *httpx.Error
	if errors.As(err, &apiErr) {
		return apiErr.Status
	}
	var httpErr *echo.HTTPError
	if errors.As(err, &httpErr) {
		return httpErr.Code
	}
	return http.StatusInternalServerError
}

// startActing makes the super admin's session act as the vendor. Acting as
// another vendor while already acting ends the first one.
func (h *handler) startActing(c echo.Context) error {
	if !currentUser(c).IsSuperAdmin {
		return httpx.NotFound("Not found.")
	}
	notFound := httpx.NotFound("Vendor not found.")
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		return notFound
	}
	ctx := c.Request().Context()
	if _, err := h.q.GetVendor(ctx, id); errors.Is(err, pgx.ErrNoRows) {
		return notFound
	} else if err != nil {
		return err
	}
	if prev, ok := auth.CurrentActing(c); ok {
		h.audit(c, prev.VendorID, auditExit, http.StatusOK)
	}
	if _, err := h.sess.StartActing(c, id); err != nil {
		return err
	}
	h.audit(c, id, auditStart, http.StatusOK)
	return h.me(c)
}

// exitActing ends the masquerade. Calling it when not acting is a no-op.
func (h *handler) exitActing(c echo.Context) error {
	if a, ok := auth.CurrentActing(c); ok {
		if err := h.sess.StopActing(c); err != nil {
			return err
		}
		h.audit(c, a.VendorID, auditExit, http.StatusOK)
	}
	return h.me(c)
}

func (h *handler) listAudit(c echo.Context) error {
	var vendor uuid.NullUUID
	if v := c.QueryParam("vendor_id"); v != "" {
		id, err := uuid.Parse(v)
		if err != nil {
			return httpx.Validation(map[string]string{"vendor_id": "Invalid vendor."})
		}
		vendor = uuid.NullUUID{UUID: id, Valid: true}
	}
	rows, err := h.q.ListAudit(c.Request().Context(), vendor)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, rows)
}
