package cart

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/admondtamang/simple-ecommerce/backend/internal/apiclient"
	"github.com/admondtamang/simple-ecommerce/backend/internal/auth"
	"github.com/admondtamang/simple-ecommerce/backend/internal/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/labstack/echo/v4"
)

// Owner says whose cart a request is about: a signed-in user's account cart,
// or else the guest cart of the Cart-Token header.
type Owner struct {
	UserID uuid.UUID // uuid.Nil for guests
	Email  string    // signed-in user's, to prefill checkout
	Name   string
	Token  string        // guest token ("" when signed in)
	Client *db.ApiClient // website the request comes from (/v1); nil on TINGO
}

func (o Owner) SignedIn() bool { return o.UserID != uuid.Nil }

// ClientID is invalid on TINGO.
func (o Owner) ClientID() uuid.NullUUID {
	if o.Client == nil {
		return uuid.NullUUID{}
	}
	return uuid.NullUUID{UUID: o.Client.ID, Valid: true}
}

// OwnerOf reads the owner from the request. A signed-in user's Cart-Token is
// ignored: their guest cart was merged into the account cart at sign-in.
func OwnerOf(c echo.Context) Owner {
	if cl, ok := apiclient.Current(c); ok {
		return Owner{Token: c.Request().Header.Get(TokenHeader), Client: &cl}
	}
	if u, ok := auth.CurrentUser(c); ok {
		return Owner{UserID: u.ID, Email: u.Email, Name: u.Name}
	}
	return Owner{Token: c.Request().Header.Get(TokenHeader)}
}

// Find returns the owner's cart, or pgx.ErrNoRows.
func Find(ctx context.Context, q *db.Queries, o Owner) (db.Cart, error) {
	if o.SignedIn() {
		return q.GetCartByUser(ctx, uuid.NullUUID{UUID: o.UserID, Valid: true})
	}
	return FindByToken(ctx, q, o.Token, o.ClientID())
}

// createCart makes the owner's cart. A guest gets a new token (returned in
// the updated Owner); a user's cart starts with their email and name.
func createCart(ctx context.Context, q *db.Queries, o Owner) (db.Cart, Owner, error) {
	if o.SignedIn() {
		c, err := createUserCart(ctx, q, o)
		return c, o, err
	}
	raw, hash, err := NewToken()
	if err != nil {
		return db.Cart{}, o, err
	}
	var c db.Cart
	if o.Client != nil {
		c, err = q.CreateApiClientCart(ctx, db.CreateApiClientCartParams{TokenHash: hash, ApiClientID: o.Client.ID})
	} else {
		c, err = q.CreateGuestCart(ctx, hash)
	}
	if err != nil {
		return db.Cart{}, o, fmt.Errorf("create cart: %w", err)
	}
	o.Token = raw
	return c, o, nil
}

func createUserCart(ctx context.Context, q *db.Queries, o Owner) (db.Cart, error) {
	cust, err := json.Marshal(Customer{Email: o.Email, Name: o.Name})
	if err != nil {
		return db.Cart{}, fmt.Errorf("encode customer: %w", err)
	}
	c, err := q.CreateUserCart(ctx, db.CreateUserCartParams{UserID: uuid.NullUUID{UUID: o.UserID, Valid: true}, Customer: cust})
	if err != nil {
		return db.Cart{}, fmt.Errorf("create user cart: %w", err)
	}
	return c, nil
}

// AdoptGuestCart is an auth.SignInHook: the guest cart of the request's
// Cart-Token is merged into the user's account cart and then deleted.
// Quantities are summed (capped at the line maximum); the account cart keeps
// its coupon and checkout details, and takes the guest's where it has none.
func AdoptGuestCart(pool *pgxpool.Pool, q *db.Queries) auth.SignInHook {
	return func(ctx context.Context, c echo.Context, userID uuid.UUID) error {
		raw := c.Request().Header.Get(TokenHeader)
		if raw == "" {
			return nil
		}
		tx, err := pool.Begin(ctx)
		if err != nil {
			return fmt.Errorf("begin merge: %w", err)
		}
		defer func() { _ = tx.Rollback(ctx) }()
		qt := q.WithTx(tx)

		guest, err := FindByToken(ctx, qt, raw, uuid.NullUUID{}) // never a cart of another website
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return fmt.Errorf("find guest cart: %w", err)
		}
		if guest, err = qt.LockCart(ctx, guest.ID); err != nil {
			return fmt.Errorf("lock guest cart: %w", err)
		}
		u, err := qt.GetUserByID(ctx, userID)
		if err != nil {
			return fmt.Errorf("get user: %w", err)
		}
		target, err := createUserCart(ctx, qt, Owner{UserID: u.ID, Email: u.Email, Name: u.Name})
		if err != nil {
			return err
		}
		if _, err := qt.LockCart(ctx, target.ID); err != nil {
			return fmt.Errorf("lock user cart: %w", err)
		}
		if err := qt.MergeCartItems(ctx, db.MergeCartItemsParams{
			TargetCartID: target.ID, SourceCartID: guest.ID, MaxQuantity: maxLineQuantity,
		}); err != nil {
			return fmt.Errorf("merge items: %w", err)
		}
		if err := qt.AdoptCartDetails(ctx, db.AdoptCartDetailsParams{TargetCartID: target.ID, SourceCartID: guest.ID}); err != nil {
			return fmt.Errorf("merge details: %w", err)
		}
		if err := qt.DeleteCart(ctx, guest.ID); err != nil {
			return fmt.Errorf("delete guest cart: %w", err)
		}
		if _, err := qt.BumpCartVersion(ctx, target.ID); err != nil {
			return fmt.Errorf("bump cart version: %w", err)
		}
		return tx.Commit(ctx)
	}
}
