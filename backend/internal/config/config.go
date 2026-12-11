// Package config loads runtime configuration from environment variables.
package config

import (
	"errors"
	"os"
	"strconv"
)

// MinSessionSecret is the shortest SESSION_SECRET accepted outside dev sign-in.
const MinSessionSecret = 32

type Config struct {
	DatabaseURL string // DATABASE_URL
	HTTPAddr    string // HTTP_ADDR
	StoreURL    string // STORE_URL: public storefront base URL, used in emails
	CORSOrigins []string

	SMTPHost string // SMTP_HOST
	SMTPPort int    // SMTP_PORT
	MailFrom string // MAIL_FROM

	// DevLogin enables password-less admin sign-in by email (DEV_LOGIN=true).
	// For local testing only; `tingo dev` turns it on.
	DevLogin bool
	// SessionSecret signs admin session cookies (SESSION_SECRET). When empty a
	// random secret is generated at start-up, so sessions end on restart.
	SessionSecret string
}

func Load() Config {
	return Config{
		DatabaseURL: env("DATABASE_URL", "postgres://postgres@localhost:5432/tingo?sslmode=disable"),
		HTTPAddr:    env("HTTP_ADDR", ":8080"),
		StoreURL:    env("STORE_URL", "http://localhost:3000"),
		CORSOrigins: []string{env("CORS_ORIGIN", "http://localhost:3000")},
		SMTPHost:    env("SMTP_HOST", "127.0.0.1"),
		SMTPPort:    envInt("SMTP_PORT", 1025),
		MailFrom:    env("MAIL_FROM", "TINGO <orders@tingo.store>"),

		DevLogin:      env("DEV_LOGIN", "") == "true",
		SessionSecret: env("SESSION_SECRET", ""),
	}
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

// CheckSessionSecret is enforced by `tingo api`: real admin sessions need a
// stable secret so they survive restarts and cannot be forged. Only dev
// sign-in (local testing) may run with a random per-process secret.
func (c Config) CheckSessionSecret() error {
	if c.DevLogin || len(c.SessionSecret) >= MinSessionSecret {
		return nil
	}
	return errors.New("SESSION_SECRET must be at least 32 characters (generate one: openssl rand -base64 32)")
}
