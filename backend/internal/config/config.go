// Package config loads runtime configuration from environment variables.
package config

import (
	"os"
	"strconv"
)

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
