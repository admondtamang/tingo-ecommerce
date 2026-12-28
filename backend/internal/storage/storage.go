// Package storage wraps S3-compatible object storage (MinIO locally, S3 in production).
package storage

import (
	"context"
	"errors"
	"fmt"
	"io"

	"github.com/admondtamang/simple-ecommerce/backend/internal/config"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

var ErrNotFound = errors.New("storage: object not found")

type Client struct {
	mc        *minio.Client
	bucket    string
	publicURL string // /api/store/images (private bucket, served by the API) or a public bucket URL
}

func New(cfg config.Config) (*Client, error) {
	if !cfg.S3Enabled() {
		return nil, nil
	}
	mc, err := minio.New(cfg.S3Endpoint, &minio.Options{
		Creds:  credentials.NewStaticV4(cfg.S3AccessKey, cfg.S3SecretKey, ""),
		Secure: cfg.S3UseSSL,
		Region: cfg.S3Region,
	})
	if err != nil {
		return nil, fmt.Errorf("storage: new client: %w", err)
	}
	return &Client{mc: mc, bucket: cfg.S3Bucket, publicURL: cfg.S3PublicURL}, nil
}

// EnsureBucket creates the bucket if it does not exist (useful for local MinIO).
func (c *Client) EnsureBucket(ctx context.Context, region string) error {
	exists, err := c.mc.BucketExists(ctx, c.bucket)
	if err != nil {
		return fmt.Errorf("storage: check bucket: %w", err)
	}
	if exists {
		return nil
	}
	return c.mc.MakeBucket(ctx, c.bucket, minio.MakeBucketOptions{Region: region})
}

// Upload stores an object and returns its public URL.
func (c *Client) Upload(ctx context.Context, key string, r io.Reader, size int64, contentType string) (string, error) {
	_, err := c.mc.PutObject(ctx, c.bucket, key, r, size, minio.PutObjectOptions{
		ContentType: contentType,
	})
	if err != nil {
		return "", fmt.Errorf("storage: put %s: %w", key, err)
	}
	return c.PublicURL(key), nil
}

// Get opens an object for reading; the caller closes it. A missing key is ErrNotFound.
func (c *Client) Get(ctx context.Context, key string) (io.ReadCloser, string, error) {
	body, info, _, err := minio.Core{Client: c.mc}.GetObject(ctx, c.bucket, key, minio.GetObjectOptions{})
	if minio.ToErrorResponse(err).Code == minio.NoSuchKey {
		return nil, "", ErrNotFound
	}
	if err != nil {
		return nil, "", fmt.Errorf("storage: get %s: %w", key, err)
	}
	return body, info.ContentType, nil
}

// Delete removes an object.
func (c *Client) Delete(ctx context.Context, key string) error {
	return c.mc.RemoveObject(ctx, c.bucket, key, minio.RemoveObjectOptions{})
}

// PublicURL returns the public URL for a key.
func (c *Client) PublicURL(key string) string {
	return c.publicURL + "/" + key
}
