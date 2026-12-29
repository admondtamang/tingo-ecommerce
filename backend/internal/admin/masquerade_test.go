package admin_test

import (
	"context"
	"net/http"
	"slices"
	"testing"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/google/uuid"
)

type actingMe struct {
	IsSuperAdmin bool `json:"is_super_admin"`
	Orgs         []struct {
		Name    string `json:"name"`
		Role    string `json:"role"`
		Vendors []struct {
			ID uuid.UUID `json:"id"`
		} `json:"vendors"`
	} `json:"orgs"`
	Acting *struct {
		VendorID   uuid.UUID `json:"vendor_id"`
		VendorName string    `json:"vendor_name"`
		StartedAt  time.Time `json:"started_at"`
		ExpiresAt  time.Time `json:"expires_at"`
	} `json:"acting"`
}

type auditRow struct {
	ID             int64     `json:"id"`
	ActorEmail     string    `json:"actor_email"`
	ActingVendorID uuid.UUID `json:"acting_vendor_id"`
	Action         string    `json:"action"`
	Method         string    `json:"method"`
	Path           string    `json:"path"`
	Route          string    `json:"route"`
	Status         int       `json:"status"`
}

func actPath(id uuid.UUID) string { return "/admin/platform/vendors/" + id.String() + "/act" }

func TestMasquerade(t *testing.T) {
	d, e := setup(t, false)
	knitlab, baseLoom := vendorID(t, d, "knitlab"), vendorID(t, d, "base-loom")
	super := signIn(t, e, "admin@tingo.store")
	owner := signIn(t, e, "owner@knitlab.co")

	// Not acting: no switcher for the super admin.
	if m := testutil.Decode[actingMe](t, super.Do(http.MethodGet, "/admin/me", nil)); m.Acting != nil || len(m.Orgs) != 0 {
		t.Fatalf("me before acting = %+v", m)
	}
	// Only super admins can act; unknown vendors are 404.
	testutil.Expect(t, owner.Do(http.MethodPost, actPath(baseLoom), nil), http.StatusNotFound)
	testutil.Expect(t, super.Do(http.MethodPost, actPath(uuid.New()), nil), http.StatusNotFound)
	testutil.Expect(t, super.Do(http.MethodPost, "/admin/platform/vendors/nope/act", nil), http.StatusNotFound)

	// Act as KnitLab: owner rights there, nowhere else.
	r := super.Do(http.MethodPost, actPath(knitlab), nil)
	testutil.Expect(t, r, http.StatusOK)
	m := testutil.Decode[actingMe](t, r)
	if m.Acting == nil || m.Acting.VendorID != knitlab || m.Acting.ExpiresAt.Sub(m.Acting.StartedAt) != 2*time.Hour ||
		len(m.Orgs) != 1 || m.Orgs[0].Role != "owner" || len(m.Orgs[0].Vendors) != 1 || m.Orgs[0].Vendors[0].ID != knitlab {
		t.Fatalf("me while acting = %+v", m)
	}
	if v := testutil.Decode[struct{ Role string }](t, super.Do(http.MethodGet, vendorPath(knitlab), nil)); v.Role != "owner" {
		t.Fatalf("role while acting = %s", v.Role)
	}

	// Platform screens are closed until exit.
	r = super.Do(http.MethodGet, "/admin/platform/coupons", nil)
	testutil.Expect(t, r, http.StatusForbidden)
	if testutil.ErrorCode(t, r) != "acting_as_vendor" {
		t.Fatalf("platform while acting: %s", r.Body)
	}

	// Changes work with owner rights and are audited, failed ones too; reads are not.
	products := vendorPath(knitlab) + "/products"
	testutil.Expect(t, super.Do(http.MethodPost, products, map[string]any{"title": "", "status": "draft"}), http.StatusUnprocessableEntity)
	testutil.Expect(t, super.Do(http.MethodPost, products, map[string]any{
		"title": "Acted Tee", "status": "draft", "price_cents": 1500,
		"variants": []map[string]any{{"size": "M", "sku": "ACT-TEE-M", "stock": 1}},
	}), http.StatusCreated)
	testutil.Expect(t, super.Do(http.MethodPost, vendorPath(knitlab)+"/members",
		map[string]string{"email": "new@knitlab.co", "role": "staff"}), http.StatusCreated)
	testutil.Expect(t, super.Do(http.MethodGet, products, nil), http.StatusOK)

	// Switching vendors while acting ends the first masquerade.
	r = super.Do(http.MethodPost, actPath(baseLoom), nil)
	testutil.Expect(t, r, http.StatusOK)
	if m := testutil.Decode[actingMe](t, r); m.Acting == nil || m.Acting.VendorID != baseLoom {
		t.Fatalf("me after switching = %+v", m)
	}

	// Exit: the switcher empties, platform opens.
	r = super.Do(http.MethodPost, "/admin/act/exit", nil)
	testutil.Expect(t, r, http.StatusOK)
	if m := testutil.Decode[actingMe](t, r); m.Acting != nil || len(m.Orgs) != 0 {
		t.Fatalf("me after exit = %+v", m)
	}
	testutil.Expect(t, super.Do(http.MethodGet, "/admin/platform/coupons", nil), http.StatusOK)
	testutil.Expect(t, super.Do(http.MethodPost, "/admin/act/exit", nil), http.StatusOK) // no-op

	rows := testutil.Decode[page[auditRow]](t, super.Do(http.MethodGet, "/admin/platform/audit", nil)).Items
	type step struct {
		action, method, route string
		vendor                uuid.UUID
		status                int
	}
	want := []step{ // newest first
		{"act.exit", "POST", "/admin/act/exit", baseLoom, 200},
		{"act.start", "POST", "/admin/platform/vendors/:id/act", baseLoom, 200},
		{"act.exit", "POST", "/admin/platform/vendors/:id/act", knitlab, 200},
		{"request", "POST", "/admin/vendors/:vendor/members", knitlab, 201},
		{"request", "POST", "/admin/vendors/:vendor/products", knitlab, 201},
		{"request", "POST", "/admin/vendors/:vendor/products", knitlab, 422},
		{"act.start", "POST", "/admin/platform/vendors/:id/act", knitlab, 200},
	}
	if len(rows) != len(want) {
		t.Fatalf("audit rows = %+v", rows)
	}
	for i, w := range want {
		got := rows[i]
		if got.Action != w.action || got.Method != w.method || got.Route != w.route || got.ActingVendorID != w.vendor ||
			got.Status != w.status || got.ActorEmail != "admin@tingo.store" {
			t.Errorf("audit[%d] = %+v, want %+v", i, got, w)
		}
	}
	if only := testutil.Decode[page[auditRow]](t, super.Do(http.MethodGet, "/admin/platform/audit?vendor_id="+baseLoom.String(), nil)).Items; len(only) != 2 {
		t.Fatalf("audit for base-loom = %+v", only)
	}
	testutil.Expect(t, owner.Do(http.MethodGet, "/admin/platform/audit", nil), http.StatusNotFound)
}

func TestMasqueradeLimits(t *testing.T) {
	d, e := setup(t, false)
	knitlab, baseLoom := vendorID(t, d, "knitlab"), vendorID(t, d, "base-loom")
	ctx := context.Background()

	// After two hours the masquerade is over and cleared from the session.
	super := signIn(t, e, "admin@tingo.store")
	testutil.Expect(t, super.Do(http.MethodPost, actPath(knitlab), nil), http.StatusOK)
	if _, err := d.Pool.Exec(ctx, "UPDATE sessions SET acting_started_at = now() - interval '2 hours 1 minute' WHERE acting_vendor_id IS NOT NULL"); err != nil {
		t.Fatal(err)
	}
	if m := testutil.Decode[actingMe](t, super.Do(http.MethodGet, "/admin/me", nil)); m.Acting != nil {
		t.Fatalf("expired masquerade still on: %+v", m.Acting)
	}
	var left int
	_ = d.Pool.QueryRow(ctx, "SELECT count(*) FROM sessions WHERE acting_vendor_id IS NOT NULL").Scan(&left)
	if left != 0 {
		t.Fatalf("%d sessions still acting", left)
	}

	// Acting state on a non-super-admin's session (e.g. after demotion) grants nothing.
	owner := signIn(t, e, "owner@knitlab.co")
	if _, err := d.Pool.Exec(ctx, `UPDATE sessions s SET acting_vendor_id = $1, acting_started_at = now()
		FROM users u WHERE u.id = s.user_id AND u.email = 'owner@knitlab.co'`, baseLoom); err != nil {
		t.Fatal(err)
	}
	testutil.Expect(t, owner.Do(http.MethodGet, vendorPath(baseLoom)+"/orders", nil), http.StatusNotFound)

	// Signing out ends it with the session.
	testutil.Expect(t, super.Do(http.MethodPost, actPath(knitlab), nil), http.StatusOK)
	testutil.Expect(t, super.Do(http.MethodPost, "/auth/logout", nil), http.StatusNoContent)
	super = signIn(t, e, "admin@tingo.store")
	if m := testutil.Decode[actingMe](t, super.Do(http.MethodGet, "/admin/me", nil)); m.Acting != nil {
		t.Fatalf("new session acting: %+v", m.Acting)
	}
}

func TestVendorProfile(t *testing.T) {
	d, e := setup(t, false)
	knitlab, baseLoom := vendorID(t, d, "knitlab"), vendorID(t, d, "base-loom")
	owner := signIn(t, e, "owner@knitlab.co")
	path := vendorPath(knitlab) + "/profile"

	r := owner.Do(http.MethodPut, path, map[string]string{
		"location": "Portland, OR", "description": "Knits.", "logo_url": "javascript:alert(1)", "banner_url": "http://plain.example/x.jpg",
	})
	testutil.Expect(t, r, http.StatusUnprocessableEntity)
	if f := testutil.Fields(t, r); f["logo_url"] == "" || f["banner_url"] == "" {
		t.Fatalf("fields = %v", f)
	}
	r = owner.Do(http.MethodPut, path, map[string]string{
		"location": " Portland, OR ", "description": "Knits from Portland.", "logo_url": "/products/cap_stone.jpg", "banner_url": "",
	})
	testutil.Expect(t, r, http.StatusOK)
	v := testutil.Decode[struct {
		Location    string `json:"location"`
		Description string `json:"description"`
		LogoURL     string `json:"logo_url"`
		BannerURL   string `json:"banner_url"`
		Role        string `json:"role"`
	}](t, r)
	if v.Location != "Portland, OR" || v.Description != "Knits from Portland." || v.LogoURL != "/products/cap_stone.jpg" || v.BannerURL != "" || v.Role != "owner" {
		t.Fatalf("saved = %+v", v)
	}
	// The store shows it.
	page := testutil.Decode[struct {
		Description string `json:"description"`
	}](t, testutil.NewClient(t, e).Do(http.MethodGet, "/store/vendors/knitlab", nil))
	if page.Description != "Knits from Portland." {
		t.Fatalf("store page = %+v", page)
	}
	// Another org's vendor: 404.
	testutil.Expect(t, owner.Do(http.MethodPut, vendorPath(baseLoom)+"/profile", map[string]string{"description": "x"}), http.StatusNotFound)
}

// The theme and photos of the vendor's own site: classic without photos until
// set, kept when a request leaves them out, and checked.
func TestVendorTheme(t *testing.T) {
	d, e := setup(t, false)
	owner := signIn(t, e, "owner@knitlab.co")
	path := vendorPath(vendorID(t, d, "knitlab")) + "/profile"
	type look struct {
		Theme  string   `json:"theme"`
		Photos []string `json:"photos"`
	}
	store := func() look {
		return testutil.Decode[look](t, testutil.NewClient(t, e).Do(http.MethodGet, "/store/vendors/knitlab", nil))
	}
	want := func(when, theme string, photos ...string) {
		t.Helper()
		if got := store(); got.Theme != theme || got.Photos == nil || !slices.Equal(got.Photos, photos) {
			t.Fatalf("%s = %+v", when, got)
		}
	}

	want("before", "classic")
	testutil.Expect(t, owner.Do(http.MethodPut, path, map[string]any{"theme": "gallery", "photos": []string{" /a.jpg ", "https://cdn.example/b.jpg"}}), http.StatusOK)
	want("after picking", "gallery", "/a.jpg", "https://cdn.example/b.jpg")
	testutil.Expect(t, owner.Do(http.MethodPut, path, map[string]string{"location": "Portland, OR"}), http.StatusOK)
	want("after a save without them", "gallery", "/a.jpg", "https://cdn.example/b.jpg")

	for _, bad := range []struct {
		field string
		body  map[string]any
	}{
		{"theme", map[string]any{"theme": "neon"}},
		{"photos", map[string]any{"photos": []string{"/a.jpg", "javascript:alert(1)"}}},
		{"photos", map[string]any{"photos": []string{""}}},
		{"photos", map[string]any{"photos": []string{"/1", "/2", "/3", "/4", "/5", "/6", "/7"}}},
	} {
		r := owner.Do(http.MethodPut, path, bad.body)
		testutil.Expect(t, r, http.StatusUnprocessableEntity)
		if f := testutil.Fields(t, r); f[bad.field] == "" {
			t.Fatalf("%v: fields = %v", bad.body, f)
		}
	}
	want("after refused saves", "gallery", "/a.jpg", "https://cdn.example/b.jpg")

	testutil.Expect(t, owner.Do(http.MethodPut, path, map[string]any{"photos": []string{}}), http.StatusOK)
	want("after removing the photos", "gallery")
}
