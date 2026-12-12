package admin

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/auth"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/labstack/echo/v4"
)

// Platform user directory: every account, with the organizations and vendors
// it can work in. Super admins can fix a name or email and send a password
// reset link; they never see or set a password themselves.

const usersPerPage = 50

type UserList struct {
	Users   []db.ListPlatformUsersRow `json:"users"`
	Total   int64                     `json:"total"`
	Page    int                       `json:"page"`
	PerPage int                       `json:"per_page"`
}

// UserDetail is one account and the organizations (with their vendors) it belongs to.
type UserDetail struct {
	ID           uuid.UUID  `json:"id"`
	Email        string     `json:"email"`
	Name         string     `json:"name"`
	IsSuperAdmin bool       `json:"is_super_admin"`
	HasPassword  bool       `json:"has_password"`
	LockedUntil  *time.Time `json:"locked_until"`
	CreatedAt    time.Time  `json:"created_at"`
	Orgs         []OrgRef   `json:"orgs"`
}

func (h *handler) listUsers(c echo.Context) error {
	kind := c.QueryParam("kind")
	if kind != "" && kind != "admin" && kind != "customer" {
		return httpx.Validation(map[string]string{"kind": "Unknown filter."})
	}
	page, _ := strconv.Atoi(c.QueryParam("page"))
	if page < 1 {
		page = 1
	}
	ctx := c.Request().Context()
	q := optional(c.QueryParam("q"))
	rows, err := h.q.ListPlatformUsers(ctx, db.ListPlatformUsersParams{
		Q: q, Kind: kind, Lim: usersPerPage, Off: int32((page - 1) * usersPerPage),
	})
	if err != nil {
		return err
	}
	total, err := h.q.CountPlatformUsers(ctx, db.CountPlatformUsersParams{Q: q, Kind: kind})
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, UserList{Users: rows, Total: total, Page: page, PerPage: usersPerPage})
}

func (h *handler) loadUser(c echo.Context) (db.User, error) {
	id, err := pathID(c, "User")
	if err != nil {
		return db.User{}, err
	}
	u, err := h.q.GetUserByID(c.Request().Context(), id)
	if errors.Is(err, pgx.ErrNoRows) {
		return u, httpx.NotFound("User not found.")
	}
	return u, err
}

func (h *handler) userDetail(ctx context.Context, u db.User) (UserDetail, error) {
	orgs, err := h.orgsForUser(ctx, u.ID)
	if err != nil {
		return UserDetail{}, err
	}
	d := UserDetail{ID: u.ID, Email: u.Email, Name: u.Name, IsSuperAdmin: u.IsSuperAdmin,
		HasPassword: u.PasswordHash != nil, CreatedAt: u.CreatedAt, Orgs: orgs}
	if u.LockedUntil != nil && u.LockedUntil.After(h.now()) {
		d.LockedUntil = u.LockedUntil
	}
	return d, nil
}

func (h *handler) getUser(c echo.Context) error {
	u, err := h.loadUser(c)
	if err != nil {
		return err
	}
	d, err := h.userDetail(c.Request().Context(), u)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, d)
}

func (h *handler) updateUser(c echo.Context) error {
	u, err := h.loadUser(c)
	if err != nil {
		return err
	}
	var req struct {
		Name  string `json:"name"`
		Email string `json:"email"`
	}
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	req.Name, req.Email = strings.TrimSpace(req.Name), strings.TrimSpace(req.Email)
	fields := map[string]string{}
	if len(req.Name) > 100 {
		fields["name"] = "Use at most 100 characters."
	}
	if !httpx.ValidEmail(req.Email) {
		fields["email"] = "Enter a valid email address."
	}
	if len(fields) > 0 {
		return httpx.Validation(fields)
	}
	ctx := c.Request().Context()
	u, err = h.q.UpdateUserProfile(ctx, db.UpdateUserProfileParams{ID: u.ID, Name: req.Name, Email: req.Email})
	if isUnique(err) {
		return httpx.Validation(map[string]string{"email": "Another account already uses this email."})
	}
	if err != nil {
		return err
	}
	d, err := h.userDetail(ctx, u)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, d)
}

// sendPasswordReset emails the user a one-time link (the same one "Forgot
// password" sends). The link is created by the worker at send time.
func (h *handler) sendPasswordReset(c echo.Context) error {
	u, err := h.loadUser(c)
	if err != nil {
		return err
	}
	if err := auth.EnqueuePasswordEmail(c.Request().Context(), h.q, auth.PasswordEmailPayload{
		UserID: u.ID, Purpose: auth.PurposeReset,
	}); err != nil {
		return err
	}
	return c.NoContent(http.StatusNoContent)
}
