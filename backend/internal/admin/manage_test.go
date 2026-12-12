package admin_test

import (
	"context"
	"net/http"
	"sync"
	"testing"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/auth"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/google/uuid"
	"github.com/labstack/echo/v4"
)

func signIn(t *testing.T, e *echo.Echo, email string) *testutil.Client {
	t.Helper()
	c := testutil.NewClient(t, e)
	testutil.Expect(t, c.Do(http.MethodPost, "/auth/login", map[string]string{"email": email, "password": "tingo-demo-pass"}), http.StatusOK)
	return c
}

type productForm struct {
	ID        uuid.UUID `json:"id"`
	Slug      string    `json:"slug"`
	Status    string    `json:"status"`
	Title     string    `json:"title"`
	UpdatedAt time.Time `json:"updated_at"`
	Variants  []struct {
		Size  string `json:"size"`
		SKU   string `json:"sku"`
		Stock int32  `json:"stock"`
	} `json:"variants"`
	CategoryIDs []uuid.UUID `json:"category_ids"`
}

func TestCatalogEditing(t *testing.T) {
	d, e := setup(t, false)
	knitlab, northline, baseLoom := vendorID(t, d, "knitlab"), vendorID(t, d, "northline"), vendorID(t, d, "base-loom")
	owner := signIn(t, e, "owner@knitlab.co")
	base := vendorPath(knitlab) + "/products"

	cats := testutil.Decode[[]struct {
		ID   uuid.UUID `json:"id"`
		Slug string    `json:"slug"`
	}](t, owner.Do(http.MethodGet, "/admin/categories", nil))
	var tops uuid.UUID
	for _, c := range cats {
		if c.Slug == "tops" {
			tops = c.ID
		}
	}

	// Validation names fields, including per-size rows.
	r := owner.Do(http.MethodPost, base, map[string]any{
		"title": "", "status": "active", "price_cents": 0, "image_url": "javascript:alert(1)",
		"variants": []map[string]any{{"size": "M", "sku": "bad sku", "stock": -1}, {"size": "m", "sku": "OK-1", "stock": 1}},
	})
	testutil.Expect(t, r, http.StatusUnprocessableEntity)
	f := testutil.Fields(t, r)
	for _, k := range []string{"title", "price_cents", "image_url", "variants.0.sku", "variants.0.stock", "variants.1.size"} {
		if f[k] == "" {
			t.Errorf("missing field error %q in %v", k, f)
		}
	}
	// A product is created for the vendor in the path; a vendor_id in the body is ignored.
	r = owner.Do(http.MethodPost, vendorPath(northline)+"/products", map[string]any{
		"vendor_id": baseLoom, "title": "Sneaky", "status": "draft", "price_cents": 1000,
		"variants": []map[string]any{{"size": "M", "sku": "SNEAKY-M", "stock": 1}},
	})
	testutil.Expect(t, r, http.StatusCreated)
	var sneakyVendor uuid.UUID
	_ = d.Pool.QueryRow(context.Background(), "SELECT vendor_id FROM products WHERE slug = 'sneaky'").Scan(&sneakyVendor)
	if sneakyVendor != northline {
		t.Fatalf("product went to vendor %s, want northline", sneakyVendor)
	}

	// Create an active product: it is on the store right away.
	r = owner.Do(http.MethodPost, base, map[string]any{
		"title": "Merino Rib Beanie", "summary": "Soft rib knit.", "color": "Rust",
		"image_url": "/products/cap_stone.jpg", "status": "active", "price_cents": 3200, "compare_at_cents": 4000,
		"category_ids": []uuid.UUID{tops},
		"variants":     []map[string]any{{"size": "One size", "sku": "kl-bn-rst-os", "stock": 5}},
	})
	testutil.Expect(t, r, http.StatusCreated)
	p := testutil.Decode[productForm](t, r)
	if p.Slug != "merino-rib-beanie" || p.Variants[0].SKU != "KL-BN-RST-OS" || len(p.CategoryIDs) != 1 {
		t.Fatalf("created = %+v", p)
	}
	anon := testutil.NewClient(t, e)
	testutil.Expect(t, anon.Do(http.MethodGet, "/store/products/merino-rib-beanie", nil), http.StatusOK)

	// Same title again gets its own slug; a used SKU is refused on its row.
	r = owner.Do(http.MethodPost, base, map[string]any{
		"title": "Merino Rib Beanie", "status": "draft", "price_cents": 3200,
		"variants": []map[string]any{{"size": "S", "sku": "NEW-S", "stock": 1}, {"size": "M", "sku": "KL-BN-RST-OS", "stock": 1}},
	})
	testutil.Expect(t, r, http.StatusUnprocessableEntity)
	if testutil.Fields(t, r)["variants.1.sku"] == "" {
		t.Fatalf("duplicate SKU: %s", r.Body)
	}
	r = owner.Do(http.MethodPost, base, map[string]any{
		"title": "Merino Rib Beanie", "status": "draft", "price_cents": 3200,
		"variants": []map[string]any{{"size": "S", "sku": "NEW-S", "stock": 1}},
	})
	testutil.Expect(t, r, http.StatusCreated)
	if s := testutil.Decode[productForm](t, r).Slug; s != "merino-rib-beanie-2" {
		t.Fatalf("second slug = %s", s)
	}

	// Stock edits are deltas: a sale while the form is open is not lost.
	loaded := testutil.Decode[productForm](t, owner.Do(http.MethodGet, base+"/"+p.ID.String(), nil))
	if _, err := d.Pool.Exec(context.Background(), "UPDATE product_variants SET stock = stock - 1 WHERE sku = 'KL-BN-RST-OS'"); err != nil {
		t.Fatal(err)
	}
	update := func(updatedAt time.Time, stock, was int32, title string) testutil.Resp {
		return owner.Do(http.MethodPut, base+"/"+p.ID.String(), map[string]any{
			"title": title, "image_url": "/products/cap_stone.jpg", "status": "active",
			"price_cents": 3000, "category_ids": []uuid.UUID{}, "updated_at": updatedAt,
			"variants": []map[string]any{
				{"size": "One size", "sku": "KL-BN-RST-OS", "stock": stock, "stock_was": was},
			},
		})
	}
	r = update(loaded.UpdatedAt, 8, 5, "Merino Rib Beanie") // admin typed 8 over the 5 shown: +3
	testutil.Expect(t, r, http.StatusOK)
	saved := testutil.Decode[productForm](t, r)
	if saved.Variants[0].Stock != 7 { // 5 - 1 sold + 3
		t.Fatalf("stock after edit = %d, want 7", saved.Variants[0].Stock)
	}
	if len(saved.CategoryIDs) != 0 {
		t.Fatalf("categories not cleared: %v", saved.CategoryIDs)
	}
	// A save based on the old version is refused.
	r = update(loaded.UpdatedAt, 8, 5, "Stale edit")
	testutil.Expect(t, r, http.StatusConflict)
	if testutil.ErrorCode(t, r) != "product_changed" {
		t.Fatalf("stale save: %s", r.Body)
	}
	// A delta that would go below zero is refused.
	if _, err := d.Pool.Exec(context.Background(), "UPDATE product_variants SET stock = 0 WHERE sku = 'KL-BN-RST-OS'"); err != nil {
		t.Fatal(err)
	}
	r = update(saved.UpdatedAt, 2, 7, "Merino Rib Beanie") // -5 from 0
	testutil.Expect(t, r, http.StatusConflict)

	// Archive: gone from the store, still listed in the admin.
	testutil.Expect(t, owner.Do(http.MethodDelete, base+"/"+p.ID.String(), nil), http.StatusNoContent)
	testutil.Expect(t, anon.Do(http.MethodGet, "/store/products/merino-rib-beanie", nil), http.StatusNotFound)

	// Another vendor's screen cannot read or touch it, even in the same org.
	other := vendorPath(northline) + "/products/" + p.ID.String()
	testutil.Expect(t, owner.Do(http.MethodGet, other, nil), http.StatusNotFound)
	testutil.Expect(t, owner.Do(http.MethodPut, other, map[string]any{
		"title": "Hijack", "status": "draft", "price_cents": 100, "updated_at": saved.UpdatedAt,
		"variants": []map[string]any{{"size": "One size", "sku": "KL-BN-RST-OS", "stock": 0}},
	}), http.StatusNotFound)
	testutil.Expect(t, owner.Do(http.MethodDelete, other, nil), http.StatusNotFound)
	super := signIn(t, e, "admin@tingo.store")
	testutil.Expect(t, super.Do(http.MethodGet, vendorPath(baseLoom)+"/products/"+p.ID.String(), nil), http.StatusNotFound)
	testutil.Expect(t, super.Do(http.MethodDelete, vendorPath(baseLoom)+"/products/"+p.ID.String(), nil), http.StatusNotFound)
}

type member struct {
	UserID      uuid.UUID `json:"user_id"`
	Email       string    `json:"email"`
	Role        string    `json:"role"`
	HasPassword bool      `json:"has_password"`
}

func TestMembers(t *testing.T) {
	d, e := setup(t, false)
	northwind := orgID(t, d, "northwind")
	path := vendorPath(vendorID(t, d, "knitlab")) + "/members"
	owner := signIn(t, e, "owner@knitlab.co")

	r := owner.Do(http.MethodPost, path, map[string]string{"email": "sam@knitlab.co", "name": "Sam", "role": "staff"})
	testutil.Expect(t, r, http.StatusCreated)
	sam := testutil.Decode[member](t, r)
	if sam.Role != "staff" || sam.HasPassword {
		t.Fatalf("added = %+v", sam)
	}
	var invites int
	_ = d.Pool.QueryRow(context.Background(), "SELECT count(*) FROM outbox WHERE topic = $1 AND payload->>'purpose' = 'invite'", auth.TopicPasswordEmail).Scan(&invites)
	if invites != 1 {
		t.Fatalf("invite emails = %d", invites)
	}
	testutil.Expect(t, owner.Do(http.MethodPost, path, map[string]string{"email": "sam@knitlab.co", "role": "staff"}), http.StatusConflict)

	// Sam sets a password from the invite link, then can work but not manage members.
	raw, err := auth.NewPasswordLink(context.Background(), d.Q, sam.UserID, auth.PurposeInvite, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	staff := testutil.NewClient(t, e)
	testutil.Expect(t, staff.Do(http.MethodPost, "/auth/password/reset", map[string]string{"token": raw, "password": "staff-password-1"}), http.StatusOK)
	testutil.Expect(t, staff.Do(http.MethodGet, vendorPath(vendorID(t, d, "northline"))+"/orders", nil), http.StatusOK)
	testutil.Expect(t, staff.Do(http.MethodGet, path, nil), http.StatusOK)
	testutil.Expect(t, staff.Do(http.MethodPost, path, map[string]string{"email": "x@knitlab.co", "role": "owner"}), http.StatusForbidden)
	testutil.Expect(t, staff.Do(http.MethodGet, "/admin/platform/orgs", nil), http.StatusNotFound)

	// The last owner can be neither demoted nor removed …
	ownerID := uuid.Nil
	for _, m := range testutil.Decode[[]member](t, owner.Do(http.MethodGet, path, nil)) {
		if m.Email == "owner@knitlab.co" {
			ownerID = m.UserID
		}
	}
	testutil.Expect(t, owner.Do(http.MethodPatch, path+"/"+ownerID.String(), map[string]string{"role": "staff"}), http.StatusConflict)
	testutil.Expect(t, owner.Do(http.MethodDelete, path+"/"+ownerID.String(), nil), http.StatusConflict)
	// … until there is another owner.
	testutil.Expect(t, owner.Do(http.MethodPatch, path+"/"+sam.UserID.String(), map[string]string{"role": "owner"}), http.StatusOK)

	// Two owners removing each other at once: one must stay.
	var wg sync.WaitGroup
	codes := make([]int, 2)
	for i, pair := range [][2]any{{owner, sam.UserID}, {staff, ownerID}} {
		wg.Add(1)
		go func(i int, c *testutil.Client, target uuid.UUID) {
			defer wg.Done()
			codes[i] = c.Do(http.MethodDelete, path+"/"+target.String(), nil).Code
		}(i, pair[0].(*testutil.Client), pair[1].(uuid.UUID))
	}
	wg.Wait()
	var owners int
	_ = d.Pool.QueryRow(context.Background(), "SELECT count(*) FROM org_memberships WHERE org_id = $1 AND role = 'owner'", northwind).Scan(&owners)
	if owners != 1 {
		t.Fatalf("owners left = %d (codes %v)", owners, codes)
	}
}

func TestPlatformAdmin(t *testing.T) {
	d, e := setup(t, false)
	owner := signIn(t, e, "owner@knitlab.co")
	testutil.Expect(t, owner.Do(http.MethodGet, "/admin/platform/coupons", nil), http.StatusNotFound)
	testutil.Expect(t, owner.Do(http.MethodPost, "/admin/platform/orgs", map[string]string{"name": "Mine"}), http.StatusNotFound)

	super := signIn(t, e, "admin@tingo.store")

	// Org + vendor; the new org shows up for the super admin.
	r := super.Do(http.MethodPost, "/admin/platform/orgs", map[string]string{"name": "Fresh Threads"})
	testutil.Expect(t, r, http.StatusCreated)
	org := testutil.Decode[struct {
		ID   uuid.UUID `json:"id"`
		Slug string    `json:"slug"`
	}](t, r)
	if org.Slug != "fresh-threads" {
		t.Fatalf("org slug = %s", org.Slug)
	}
	r = super.Do(http.MethodPost, "/admin/platform/vendors", map[string]any{
		"org_id": org.ID, "name": "Fresh Threads", "location": "Denver, CO", "notification_email": "bad",
		"cod_enabled": true, "commission_bps": 1200, "dispatch_sla": "48h",
	})
	testutil.Expect(t, r, http.StatusUnprocessableEntity)
	r = super.Do(http.MethodPost, "/admin/platform/vendors", map[string]any{
		"org_id": org.ID, "name": "Fresh Threads", "location": "Denver, CO", "notification_email": "",
		"cod_enabled": true, "commission_bps": 1200, "dispatch_sla": "48h",
	})
	testutil.Expect(t, r, http.StatusCreated)
	v := testutil.Decode[struct {
		ID                uuid.UUID `json:"id"`
		NotificationEmail *string   `json:"notification_email"`
		Active            bool      `json:"active"`
	}](t, r)
	if v.NotificationEmail != nil || !v.Active {
		t.Fatalf("vendor = %+v", v)
	}
	r = super.Do(http.MethodPut, "/admin/platform/vendors/"+v.ID.String(), map[string]any{
		"name": "Fresh Threads", "location": "Denver, CO", "notification_email": "hi@fresh.example",
		"cod_enabled": true, "commission_bps": 1000, "dispatch_sla": "24h", "active": false,
	})
	testutil.Expect(t, r, http.StatusOK)

	// Coupons: codes are unique and upper-cased; a used coupon is deactivated, not deleted.
	r = super.Do(http.MethodPost, "/admin/platform/coupons", map[string]any{"code": "spring25", "kind": "percent", "value": 25, "active": true})
	testutil.Expect(t, r, http.StatusCreated)
	cp := testutil.Decode[struct {
		ID   uuid.UUID `json:"id"`
		Code string    `json:"code"`
	}](t, r)
	if cp.Code != "SPRING25" {
		t.Fatalf("code = %s", cp.Code)
	}
	testutil.Expect(t, super.Do(http.MethodPost, "/admin/platform/coupons", map[string]any{"code": "SPRING25", "kind": "fixed", "value": 500, "active": true}), http.StatusUnprocessableEntity)
	testutil.Expect(t, super.Do(http.MethodPost, "/admin/platform/coupons", map[string]any{"code": "BIG", "kind": "percent", "value": 150, "active": true}), http.StatusUnprocessableEntity)
	if _, err := d.Pool.Exec(context.Background(), "UPDATE coupons SET used_count = 3 WHERE id = $1", cp.ID); err != nil {
		t.Fatal(err)
	}
	r = super.Do(http.MethodPut, "/admin/platform/coupons/"+cp.ID.String(), map[string]any{"kind": "percent", "value": 20, "max_uses": 2, "active": true})
	testutil.Expect(t, r, http.StatusUnprocessableEntity)
	r = super.Do(http.MethodDelete, "/admin/platform/coupons/"+cp.ID.String(), nil)
	testutil.Expect(t, r, http.StatusOK)
	if testutil.Decode[struct{ Deleted bool }](t, r).Deleted {
		t.Fatal("used coupon was deleted")
	}
	var active bool
	_ = d.Pool.QueryRow(context.Background(), "SELECT active FROM coupons WHERE id = $1", cp.ID).Scan(&active)
	if active {
		t.Fatal("used coupon still active")
	}

	// Categories: two levels at most; only empty ones can be deleted.
	var tops, tees uuid.UUID
	r = super.Do(http.MethodPost, "/admin/platform/categories", map[string]any{"name": "Tees", "parent_id": nil, "position": 5})
	testutil.Expect(t, r, http.StatusCreated)
	tees = testutil.Decode[struct{ ID uuid.UUID }](t, r).ID
	_ = d.Pool.QueryRow(context.Background(), "SELECT id FROM categories WHERE slug = 'tops'").Scan(&tops)
	testutil.Expect(t, super.Do(http.MethodPut, "/admin/platform/categories/"+tees.String(),
		map[string]any{"name": "Tees", "parent_id": tops, "position": 1}), http.StatusOK)
	r = super.Do(http.MethodPost, "/admin/platform/categories", map[string]any{"name": "V-necks", "parent_id": tees})
	testutil.Expect(t, r, http.StatusUnprocessableEntity) // third level
	testutil.Expect(t, super.Do(http.MethodPost, "/admin/platform/categories", map[string]any{"name": "Tees"}), http.StatusUnprocessableEntity)
	testutil.Expect(t, super.Do(http.MethodDelete, "/admin/platform/categories/"+tops.String(), nil), http.StatusConflict)
	testutil.Expect(t, super.Do(http.MethodDelete, "/admin/platform/categories/"+tees.String(), nil), http.StatusNoContent)
}
