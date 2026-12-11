package auth

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/admondtamang/simple-ecommerce/backend/internal/httpx"
	"github.com/jackc/pgx/v5/pgxpool"
)

// BootstrapResult is what `tingo create-admin` reports.
type BootstrapResult struct {
	Email string
	// Token is a one-time invite token to set a password (7 days), or empty
	// when the account already has one (it keeps it).
	Token string
}

// BootstrapSuperAdmin makes email a super admin, creating the account if
// needed. It is the only way to get the first admin into a production
// database, which has no seed data. Run from the server's console only.
func BootstrapSuperAdmin(ctx context.Context, pool *pgxpool.Pool, q *db.Queries, email, name string, now time.Time) (BootstrapResult, error) {
	email = normalizeEmail(email)
	if !httpx.ValidEmail(email) {
		return BootstrapResult{}, errors.New("enter a valid email address")
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return BootstrapResult{}, fmt.Errorf("begin: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	qtx := q.WithTx(tx)

	u, err := qtx.EnsureUserByEmail(ctx, db.EnsureUserByEmailParams{Email: email, Name: name})
	if err != nil {
		return BootstrapResult{}, fmt.Errorf("ensure user: %w", err)
	}
	if err := qtx.SetSuperAdmin(ctx, u.ID); err != nil {
		return BootstrapResult{}, fmt.Errorf("grant super admin: %w", err)
	}
	res := BootstrapResult{Email: u.Email}
	if u.PasswordHash == nil {
		if res.Token, err = NewPasswordLink(ctx, qtx, u.ID, PurposeInvite, now); err != nil {
			return BootstrapResult{}, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return BootstrapResult{}, fmt.Errorf("commit: %w", err)
	}
	return res, nil
}
