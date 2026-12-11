package cart_test

import (
	"context"
	"testing"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/cart"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/google/uuid"
)

func TestDeleteIdleGuestCarts(t *testing.T) {
	d := testutil.NewDeps(t)
	ctx := context.Background()
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := d.Pool.Exec(ctx, sql, args...); err != nil {
			t.Fatalf("%s: %v", sql, err)
		}
	}
	newGuest := func(age time.Duration) uuid.UUID {
		t.Helper()
		_, hash, err := cart.NewToken()
		if err != nil {
			t.Fatal(err)
		}
		c, err := d.Q.CreateGuestCart(ctx, hash)
		if err != nil {
			t.Fatal(err)
		}
		exec(`INSERT INTO cart_items (cart_id, variant_id, quantity)
		      SELECT $1, id, 1 FROM product_variants WHERE sku = 'TG-HD-420-CBL-M'`, c.ID)
		exec(`UPDATE carts SET updated_at = now() - $2::interval WHERE id = $1`, c.ID, age.String())
		return c.ID
	}

	idle := newGuest(cart.GuestCartTTL + time.Hour)
	fresh := newGuest(cart.GuestCartTTL - time.Hour)

	// A signed-in user's cart is never swept, however old.
	var user uuid.UUID
	if err := d.Pool.QueryRow(ctx, `SELECT id FROM users WHERE email = 'owner@knitlab.co'`).Scan(&user); err != nil {
		t.Fatal(err)
	}
	var userCart uuid.UUID
	if err := d.Pool.QueryRow(ctx,
		`INSERT INTO carts (user_id, updated_at) VALUES ($1, now() - interval '400 days') RETURNING id`, user).Scan(&userCart); err != nil {
		t.Fatal(err)
	}

	n, err := cart.DeleteIdleGuestCarts(ctx, d.Q, time.Now())
	if err != nil || n != 1 {
		t.Fatalf("deleted %d, err %v; want 1", n, err)
	}
	left := map[uuid.UUID]bool{}
	rows, err := d.Pool.Query(ctx, `SELECT id FROM carts`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var id uuid.UUID
		if err := rows.Scan(&id); err != nil {
			t.Fatal(err)
		}
		left[id] = true
	}
	if left[idle] || !left[fresh] || !left[userCart] {
		t.Fatalf("idle gone=%v fresh kept=%v user kept=%v", !left[idle], left[fresh], left[userCart])
	}
	var items int
	if err := d.Pool.QueryRow(ctx, `SELECT count(*) FROM cart_items WHERE cart_id = $1`, idle).Scan(&items); err != nil || items != 0 {
		t.Fatalf("idle cart items left: %d, %v", items, err)
	}
}
