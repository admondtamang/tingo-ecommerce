// Package config loads runtime configuration from environment variables.
package config

import (
	"errors"
	"fmt"
	"net/mail"
	"net/url"
	"os"
	"strconv"
	"strings"
)

// SMTP transport security (SMTP_TLS).
const (
	SMTPTLSAuto     = ""         // STARTTLS when offered (development default; Mailpit offers none)
	SMTPTLSStartTLS = "starttls" // STARTTLS required (port 587)
	SMTPTLSImplicit = "tls"      // TLS from the first byte (port 465)
	SMTPTLSNone     = "none"     // plain text; only for a relay on a private network, never with credentials
)

type Config struct {
	// Env is APP_ENV: "production" turns on the startup checks in Validate
	// and JSON logs. Anything else is development.
	Env string

	DatabaseURL string // DATABASE_URL
	HTTPAddr    string // HTTP_ADDR
	StoreURL    string // STORE_URL: public storefront base URL, used in emails and for the Secure cookie flag
	CORSOrigins []string

	SMTPHost     string // SMTP_HOST
	SMTPPort     int    // SMTP_PORT
	SMTPUsername string // SMTP_USERNAME (optional)
	SMTPPassword string // SMTP_PASSWORD (optional)
	SMTPTLS      string // SMTP_TLS: "", starttls, tls or none
	MailFrom     string // MAIL_FROM

	// DevLogin enables password-less admin sign-in by email (DEV_LOGIN=true).
	// For local testing only; `tingo dev` turns it on. Refused in production.
	DevLogin bool

	// GeocoderURL is the Photon instance used for address autocomplete
	// (GEOCODER_URL). "off" turns autocomplete off (manual entry only).
	// The public instance is fair-use; self-host Photon in production.
	GeocoderURL string

	// UPS Rating API (OAuth client credentials). All three set = UPS offered
	// at checkout; none set = UPS hidden. UPSEnv "production" uses the live
	// UPS host, anything else the UPS test host (UPS_ENV).
	UPSClientID      string // UPS_CLIENT_ID
	UPSClientSecret  string // UPS_CLIENT_SECRET
	UPSAccountNumber string // UPS_ACCOUNT_NUMBER
	UPSEnv           string // UPS_ENV: test (default) | production
	UPSBaseURL       string // UPS_BASE_URL: tests and local fakes only; refused in production

	// S3-compatible object storage for product images.
	S3Endpoint     string // S3_ENDPOINT (e.g. localhost:9000 for MinIO)
	S3Bucket       string // S3_BUCKET
	S3AccessKey    string // S3_ACCESS_KEY
	S3SecretKey    string // S3_SECRET_KEY
	S3Region       string // S3_REGION
	S3UsePathStyle bool   // S3_USE_PATH_STYLE (true for MinIO)
	S3PublicURL    string // S3_PUBLIC_URL — public base URL of the bucket
	S3UseSSL       bool   // S3_USE_SSL — use HTTPS to reach the endpoint

	databaseURLSet bool
}

func Load() Config {
	_, dbSet := os.LookupEnv("DATABASE_URL")
	return Config{
		Env:          strings.ToLower(env("APP_ENV", "development")),
		DatabaseURL:  env("DATABASE_URL", "postgres://postgres@localhost:5432/tingo?sslmode=disable"),
		HTTPAddr:     env("HTTP_ADDR", ":8080"),
		StoreURL:     strings.TrimRight(env("STORE_URL", "http://localhost:3000"), "/"),
		CORSOrigins:  list(env("CORS_ORIGIN", "http://localhost:3000")),
		SMTPHost:     env("SMTP_HOST", "127.0.0.1"),
		SMTPPort:     envInt("SMTP_PORT", 1025),
		SMTPUsername: os.Getenv("SMTP_USERNAME"),
		SMTPPassword: os.Getenv("SMTP_PASSWORD"),
		SMTPTLS:      strings.ToLower(os.Getenv("SMTP_TLS")),
		MailFrom:     env("MAIL_FROM", "TINGO <orders@tingo.store>"),

		DevLogin:         env("DEV_LOGIN", "") == "true",
		GeocoderURL:      unlessOff(env("GEOCODER_URL", "https://photon.komoot.io")),
		UPSClientID:      os.Getenv("UPS_CLIENT_ID"),
		UPSClientSecret:  os.Getenv("UPS_CLIENT_SECRET"),
		UPSAccountNumber: os.Getenv("UPS_ACCOUNT_NUMBER"),
		UPSEnv:           strings.ToLower(env("UPS_ENV", "test")),
		UPSBaseURL:       os.Getenv("UPS_BASE_URL"),
		S3Endpoint:       os.Getenv("S3_ENDPOINT"),
		S3Bucket:         os.Getenv("S3_BUCKET"),
		S3AccessKey:      os.Getenv("S3_ACCESS_KEY"),
		S3SecretKey:      os.Getenv("S3_SECRET_KEY"),
		S3Region:         env("S3_REGION", "us-east-1"),
		S3UsePathStyle:   os.Getenv("S3_USE_PATH_STYLE") == "true",
		S3PublicURL:      strings.TrimRight(os.Getenv("S3_PUBLIC_URL"), "/"),
		S3UseSSL:         os.Getenv("S3_USE_SSL") == "true",
		databaseURLSet:   dbSet && os.Getenv("DATABASE_URL") != "",
	}
}

// Production reports whether APP_ENV=production.
func (c Config) Production() bool { return c.Env == "production" }

// S3Enabled reports whether S3 image upload is configured.
func (c Config) S3Enabled() bool { return c.S3Endpoint != "" }

// Validate checks the settings every environment needs, and in production
// refuses anything unsafe. It lists every problem at once.
func (c Config) Validate() error {
	var errs []error
	bad := func(format string, a ...any) { errs = append(errs, fmt.Errorf(format, a...)) }

	switch c.SMTPTLS {
	case SMTPTLSAuto, SMTPTLSStartTLS, SMTPTLSImplicit, SMTPTLSNone:
	default:
		bad("SMTP_TLS must be starttls, tls or none (got %q)", c.SMTPTLS)
	}
	if (c.SMTPUsername == "") != (c.SMTPPassword == "") {
		bad("set both SMTP_USERNAME and SMTP_PASSWORD, or neither")
	}
	if c.SMTPPassword != "" && (c.SMTPTLS == SMTPTLSNone || c.SMTPTLS == SMTPTLSAuto) {
		bad("SMTP credentials need SMTP_TLS=starttls or tls, so they are never sent in plain text")
	}
	if _, err := mail.ParseAddress(c.MailFrom); err != nil {
		bad("MAIL_FROM is not a valid address: %v", err)
	}
	if n := countSet(c.UPSClientID, c.UPSClientSecret, c.UPSAccountNumber); n != 0 && n != 3 {
		bad("set all of UPS_CLIENT_ID, UPS_CLIENT_SECRET and UPS_ACCOUNT_NUMBER, or none (UPS off)")
	}
	if n := countSet(c.S3Endpoint, c.S3Bucket, c.S3AccessKey, c.S3SecretKey, c.S3PublicURL); n != 0 && n != 5 {
		bad("set all of S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY and S3_PUBLIC_URL, or none (image upload off)")
	}
	if c.UPSEnv != "" && c.UPSEnv != "test" && c.UPSEnv != "production" {
		bad("UPS_ENV must be test or production (got %q)", c.UPSEnv)
	}
	store, err := url.Parse(c.StoreURL)
	if err != nil || store.Host == "" || (store.Scheme != "http" && store.Scheme != "https") {
		bad("STORE_URL must be an absolute http(s) URL (got %q)", c.StoreURL)
	}

	if c.Production() {
		if c.DevLogin {
			bad("DEV_LOGIN=true is not allowed in production")
		}
		if !c.databaseURLSet {
			bad("DATABASE_URL must be set in production")
		}
		if store != nil && store.Scheme != "https" {
			bad("STORE_URL must use https in production, so the session cookie is Secure")
		}
		for _, o := range c.CORSOrigins {
			if !strings.HasPrefix(o, "https://") {
				bad("CORS_ORIGIN entries must use https in production (got %q)", o)
			}
		}
		if c.UPSBaseURL != "" {
			bad("UPS_BASE_URL is for tests only; use UPS_ENV=production")
		}
		if c.SMTPTLS == SMTPTLSAuto {
			bad("set SMTP_TLS in production (starttls, tls, or none for a private relay)")
		}
	}
	return errors.Join(errs...)
}

func countSet(vals ...string) int {
	n := 0
	for _, v := range vals {
		if v != "" {
			n++
		}
	}
	return n
}

func unlessOff(v string) string {
	if v == "off" {
		return ""
	}
	return v
}

func env(key, def string) string {
	if v, ok := os.LookupEnv(key); ok && v != "" {
		return v
	}
	return def
}

func envInt(key string, def int) int {
	if v, err := strconv.Atoi(os.Getenv(key)); err == nil {
		return v
	}
	return def
}

// list splits a comma-separated value, dropping blanks and trailing slashes.
func list(s string) []string {
	var out []string
	for _, p := range strings.Split(s, ",") {
		if p = strings.TrimRight(strings.TrimSpace(p), "/"); p != "" {
			out = append(out, p)
		}
	}
	return out
}
