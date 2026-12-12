package admin_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/google/uuid"
)

// A super admin edits any vendor directly, without acting; each change is audited
// against that vendor, and platform changes are audited with no vendor.
func TestSuperAdminEditsDirectly(t *testing.T) {
	d, e := setup(t, false)
	baseLoom := vendorID(t, d, "base-loom")
	super := signIn(t, e, "admin@tingo.store")

	testutil.Expect(t, super.Do(http.MethodPut, vendorPath(baseLoom)+"/profile",
		map[string]string{"location": "Austin, TX", "description": "Edited by TINGO."}), http.StatusOK)
	var desc string
	if err := d.Pool.QueryRow(context.Background(), "SELECT description FROM vendors WHERE id = $1", baseLoom).Scan(&desc); err != nil || desc != "Edited by TINGO." {
		t.Fatalf("description = %q (%v)", desc, err)
	}
	testutil.Expect(t, super.Do(http.MethodPost, "/admin/platform/orgs", map[string]string{"name": "Audit Co"}), http.StatusCreated)

	rows := testutil.Decode[page[auditRow]](t, super.Do(http.MethodGet, "/admin/platform/audit", nil)).Items
	if len(rows) != 2 || rows[0].Route != "/admin/platform/orgs" || rows[0].ActingVendorID != uuid.Nil ||
		rows[1].ActingVendorID != baseLoom || rows[1].Method != http.MethodPut || rows[1].Status != http.StatusOK {
		t.Fatalf("audit = %+v", rows)
	}

	// Org members' own changes are not audited.
	owner := signIn(t, e, "owner@knitlab.co")
	testutil.Expect(t, owner.Do(http.MethodPut, vendorPath(vendorID(t, d, "knitlab"))+"/profile",
		map[string]string{"location": "Portland, OR"}), http.StatusOK)
	if n := len(testutil.Decode[page[auditRow]](t, super.Do(http.MethodGet, "/admin/platform/audit", nil)).Items); n != 2 {
		t.Fatalf("audit rows after an owner's change = %d", n)
	}
}

type userRow struct {
	ID           uuid.UUID `json:"id"`
	Email        string    `json:"email"`
	IsSuperAdmin bool      `json:"is_super_admin"`
	OrgNames     string    `json:"org_names"`
	VendorNames  string    `json:"vendor_names"`
}

type userList struct {
	Users []userRow `json:"items"`
	Total int       `json:"total"`
}

type userDetail struct {
	Email string `json:"email"`
	Name  string `json:"name"`
	Orgs  []struct {
		Name    string `json:"name"`
		Role    string `json:"role"`
		Vendors []struct {
			Name string `json:"name"`
		} `json:"vendors"`
	} `json:"orgs"`
}

func TestPlatformUsers(t *testing.T) {
	d, e := setup(t, false)
	ctx := context.Background()
	super := signIn(t, e, "admin@tingo.store")
	owner := signIn(t, e, "owner@knitlab.co")

	all := testutil.Decode[userList](t, super.Do(http.MethodGet, "/admin/platform/users", nil))
	if all.Total != 4 || len(all.Users) != 4 || !all.Users[0].IsSuperAdmin {
		t.Fatalf("users = %+v", all)
	}
	var kira userRow
	for _, u := range all.Users {
		if u.Email == "owner@knitlab.co" {
			kira = u
		}
	}
	if kira.OrgNames != "Northwind Collective (owner)" || kira.VendorNames != "KnitLab Studio, Northline Apparel" {
		t.Fatalf("owner row = %+v", kira)
	}
	if l := testutil.Decode[userList](t, super.Do(http.MethodGet, "/admin/platform/users?kind=customer", nil)); l.Total != 1 || l.Users[0].Email != "shopper@tingo.store" {
		t.Fatalf("customers = %+v", l)
	}
	if l := testutil.Decode[userList](t, super.Do(http.MethodGet, "/admin/platform/users?kind=admin&q=yangla", nil)); l.Total != 1 {
		t.Fatalf("search = %+v", l)
	}
	testutil.Expect(t, super.Do(http.MethodGet, "/admin/platform/users?kind=x", nil), http.StatusUnprocessableEntity)
	testutil.Expect(t, owner.Do(http.MethodGet, "/admin/platform/users", nil), http.StatusNotFound)

	path := "/admin/platform/users/" + kira.ID.String()
	u := testutil.Decode[userDetail](t, super.Do(http.MethodGet, path, nil))
	if len(u.Orgs) != 1 || u.Orgs[0].Role != "owner" || len(u.Orgs[0].Vendors) != 2 {
		t.Fatalf("detail = %+v", u)
	}
	testutil.Expect(t, super.Do(http.MethodGet, "/admin/platform/users/"+uuid.NewString(), nil), http.StatusNotFound)

	// Edit: validation, duplicate email, then a real change.
	testutil.Expect(t, super.Do(http.MethodPatch, path, map[string]string{"name": "Kira", "email": "nope"}), http.StatusUnprocessableEntity)
	r := super.Do(http.MethodPatch, path, map[string]string{"name": "Kira", "email": "shopper@tingo.store"})
	testutil.Expect(t, r, http.StatusUnprocessableEntity)
	r = super.Do(http.MethodPatch, path, map[string]string{"name": "Kira Lab-Smith", "email": "kira@knitlab.co"})
	if u := testutil.Decode[userDetail](t, r); u.Email != "kira@knitlab.co" || u.Name != "Kira Lab-Smith" {
		t.Fatalf("updated = %+v", u)
	}

	// Reset: a password email is queued (the link is made by the worker).
	testutil.Expect(t, super.Do(http.MethodPost, path+"/password-reset", nil), http.StatusNoContent)
	var n int
	if err := d.Pool.QueryRow(ctx, `SELECT count(*) FROM outbox WHERE topic = 'email.password_link'
		AND payload->>'user_id' = $1 AND payload->>'purpose' = 'reset'`, kira.ID.String()).Scan(&n); err != nil || n != 1 {
		t.Fatalf("reset emails = %d (%v)", n, err)
	}
	testutil.Expect(t, owner.Do(http.MethodPost, path+"/password-reset", nil), http.StatusNotFound)
}
