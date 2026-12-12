package admin

import (
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/admondtamang/simple-ecommerce/backend/internal/auth"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/labstack/echo/v4"
)

// Members of the organization that owns the vendor in the path. Anyone in the org can list them; owners (and
// super admins) add, re-role and remove. Adding someone emails them a link to
// set their password; an org always keeps at least one owner.

const (
	RoleOwner = "owner"
	RoleStaff = "staff"
)

func validRole(r string) bool { return r == RoleOwner || r == RoleStaff }

func (h *handler) listMembers(c echo.Context) error {
	rows, err := h.q.ListMembers(c.Request().Context(), currentVendor(c).OrgID)
	if err != nil {
		return err
	}
	return c.JSON(http.StatusOK, rows)
}

func (h *handler) addMember(c echo.Context) error {
	var req struct {
		Email string `json:"email"`
		Name  string `json:"name"`
		Role  string `json:"role"`
	}
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	req.Email, req.Name = strings.TrimSpace(req.Email), strings.TrimSpace(req.Name)
	f := map[string]string{}
	if !httpx.ValidEmail(req.Email) {
		f["email"] = "Enter a valid email address."
	}
	if tooLong(req.Name, 100) {
		f["name"] = "Use at most 100 characters."
	}
	if !validRole(req.Role) {
		f["role"] = "Choose owner or staff."
	}
	if len(f) > 0 {
		return httpx.Validation(f)
	}
	ctx := c.Request().Context()
	orgID := currentVendor(c).OrgID

	tx, err := h.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := h.q.WithTx(tx)

	org, err := q.GetOrganization(ctx, orgID)
	if err != nil {
		return err
	}
	u, err := q.EnsureUserByEmail(ctx, db.EnsureUserByEmailParams{Email: req.Email, Name: req.Name})
	if err != nil {
		return fmt.Errorf("ensure user: %w", err)
	}
	if _, err := q.GetMembership(ctx, db.GetMembershipParams{OrgID: orgID, UserID: u.ID}); err == nil {
		return httpx.New(http.StatusConflict, "already_member", req.Email+" is already a member.").
			WithFields(map[string]string{"email": "Already a member of this organization."})
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if _, err := q.UpsertMembership(ctx, db.UpsertMembershipParams{OrgID: orgID, UserID: u.ID, Role: req.Role}); err != nil {
		return fmt.Errorf("add member: %w", err)
	}
	if err := auth.EnqueuePasswordEmail(ctx, q, auth.PasswordEmailPayload{
		UserID: u.ID, Purpose: auth.PurposeInvite, OrgName: org.Name,
	}); err != nil {
		return err
	}
	m, err := q.GetMember(ctx, db.GetMemberParams{OrgID: orgID, UserID: u.ID})
	if err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}
	return c.JSON(http.StatusCreated, m)
}

func memberID(c echo.Context) (uuid.UUID, error) {
	id, err := uuid.Parse(c.Param("user"))
	if err != nil {
		return uuid.Nil, httpx.NotFound("Member not found.")
	}
	return id, nil
}

func errLastOwner() error {
	return httpx.New(http.StatusConflict, "last_owner", "An organization needs at least one owner. Make someone else an owner first.")
}

// changeMember sets a new role, or removes the member when role is "".
// The org's owner rows are locked first, so the last-owner check holds
// under concurrent changes.
func (h *handler) changeMember(c echo.Context, role string) error {
	uid, err := memberID(c)
	if err != nil {
		return err
	}
	ctx := c.Request().Context()
	orgID := currentVendor(c).OrgID

	tx, err := h.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	q := h.q.WithTx(tx)

	owners, err := q.LockOrgOwners(ctx, orgID)
	if err != nil {
		return err
	}
	cur, err := q.GetMembership(ctx, db.GetMembershipParams{OrgID: orgID, UserID: uid})
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Member not found.")
	}
	if err != nil {
		return err
	}
	if cur.Role == RoleOwner && role != RoleOwner && len(owners) <= 1 {
		return errLastOwner()
	}
	if role == "" {
		if _, err := q.DeleteMembership(ctx, db.DeleteMembershipParams{OrgID: orgID, UserID: uid}); err != nil {
			return err
		}
		if err := tx.Commit(ctx); err != nil {
			return fmt.Errorf("commit: %w", err)
		}
		return c.NoContent(http.StatusNoContent)
	}
	if _, err := q.UpsertMembership(ctx, db.UpsertMembershipParams{OrgID: orgID, UserID: uid, Role: role}); err != nil {
		return err
	}
	m, err := q.GetMember(ctx, db.GetMemberParams{OrgID: orgID, UserID: uid})
	if err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}
	return c.JSON(http.StatusOK, m)
}

func (h *handler) updateMember(c echo.Context) error {
	var req struct {
		Role string `json:"role"`
	}
	if err := httpx.Bind(c, &req); err != nil {
		return err
	}
	if !validRole(req.Role) {
		return httpx.Validation(map[string]string{"role": "Choose owner or staff."})
	}
	return h.changeMember(c, req.Role)
}

func (h *handler) removeMember(c echo.Context) error { return h.changeMember(c, "") }
