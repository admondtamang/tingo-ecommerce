package admin_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
	"github.com/google/uuid"
)

// Uploads are larger than the API-wide 1 MB body limit, which must still hold elsewhere.
func TestImageUploadBodyLimit(t *testing.T) {
	d, e := setup(t, false)
	owner := signIn(t, e, "owner@knitlab.co")
	products := vendorPath(vendorID(t, d, "knitlab")) + "/products"
	images := products + "/" + uuid.NewString() + "/images"

	// Tests have no storage, so a body that gets past the limits answers 503.
	testutil.Expect(t, owner.Do(http.MethodPost, images, strings.Repeat("x", 5<<20)), http.StatusServiceUnavailable)
	testutil.Expect(t, owner.Do(http.MethodPost, images, strings.Repeat("x", 51<<20)), http.StatusRequestEntityTooLarge)
	testutil.Expect(t, owner.Do(http.MethodPost, products, strings.Repeat("x", 2<<20)), http.StatusRequestEntityTooLarge)
}
