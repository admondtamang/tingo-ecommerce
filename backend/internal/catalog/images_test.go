package catalog_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/admondtamang/simple-ecommerce/backend/internal/server"
	"github.com/admondtamang/simple-ecommerce/backend/internal/storage"
	"github.com/admondtamang/simple-ecommerce/backend/internal/testutil"
)

func TestUploadedImage(t *testing.T) {
	const img = "/products/7b0f3c1e-5d1a-4a39-9d57-0f6f3f1f0a11/a.png"
	s3 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/tingo"+img {
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`<Error><Code>NoSuchKey</Code></Error>`))
			return
		}
		w.Header().Set("Content-Type", "image/png")
		w.Header().Set("Last-Modified", "Mon, 28 Dec 2026 10:00:00 GMT")
		_, _ = w.Write([]byte("png bytes"))
	}))
	defer s3.Close()

	d := testutil.NewDeps(t)
	off := testutil.NewClient(t, server.New(d))
	testutil.Expect(t, off.Do(http.MethodGet, "/store/images"+img, nil), http.StatusNotFound)

	d.Cfg.S3Endpoint, d.Cfg.S3Bucket, d.Cfg.S3Region = strings.TrimPrefix(s3.URL, "http://"), "tingo", "us-east-1"
	d.Cfg.S3AccessKey, d.Cfg.S3SecretKey = "key", "secret"
	var err error
	if d.Storage, err = storage.New(d.Cfg); err != nil {
		t.Fatal(err)
	}
	c := testutil.NewClient(t, server.New(d))
	res := c.Do(http.MethodGet, "/store/images"+img, nil)
	testutil.Expect(t, res, http.StatusOK)
	if string(res.Body) != "png bytes" || res.Headers.Get("Content-Type") != "image/png" || !strings.Contains(res.Headers.Get("Cache-Control"), "immutable") {
		t.Fatalf("image: %q %v", res.Body, res.Headers)
	}
	testutil.Expect(t, c.Do(http.MethodGet, "/store/images"+strings.Replace(img, "a.png", "b.png", 1), nil), http.StatusNotFound)
	testutil.Expect(t, c.Do(http.MethodGet, "/store/images/products/not-a-product/a.png", nil), http.StatusNotFound)
	testutil.Expect(t, c.Do(http.MethodGet, "/store/images"+strings.Replace(img, "a.png", "..%2F..%2Fa.png", 1), nil), http.StatusNotFound)
}
