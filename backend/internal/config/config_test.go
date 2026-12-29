package config

import (
	"strings"
	"testing"
)

func prod() Config {
	return Config{
		Env:            "production",
		DatabaseURL:    "postgres://u:p@db.example.com/tingo?sslmode=require",
		databaseURLSet: true,
		StoreURL:       "https://shop.example.com",
		CORSOrigins:    []string{"https://shop.example.com"},
		SMTPHost:       "smtp.example.com",
		SMTPPort:       587,
		SMTPUsername:   "apikey",
		SMTPPassword:   "not-a-real-secret",
		SMTPTLS:        SMTPTLSStartTLS,
		MailFrom:       "TINGO <orders@example.com>",
	}
}

func TestValidate(t *testing.T) {
	if err := prod().Validate(); err != nil {
		t.Fatalf("valid production config refused: %v", err)
	}
	dev := Config{Env: "development", StoreURL: "http://localhost:3000", MailFrom: "a@b.co", DevLogin: true}
	if err := dev.Validate(); err != nil {
		t.Fatalf("development config refused: %v", err)
	}

	cases := []struct {
		name   string
		change func(*Config)
		want   string
	}{
		{"dev login", func(c *Config) { c.DevLogin = true }, "DEV_LOGIN"},
		{"http store", func(c *Config) { c.StoreURL = "http://shop.example.com" }, "https"},
		{"no database url", func(c *Config) { c.databaseURLSet = false }, "DATABASE_URL"},
		{"http cors", func(c *Config) { c.CORSOrigins = []string{"http://x.example.com"} }, "CORS_ORIGIN"},
		{"tls unset", func(c *Config) { c.SMTPTLS = ""; c.SMTPUsername = ""; c.SMTPPassword = "" }, "SMTP_TLS"},
		{"creds in plain text", func(c *Config) { c.SMTPTLS = SMTPTLSNone }, "plain text"},
		{"half creds", func(c *Config) { c.SMTPPassword = "" }, "both"},
		{"bad tls mode", func(c *Config) { c.SMTPTLS = "ssl" }, "SMTP_TLS must be"},
		{"bad from", func(c *Config) { c.MailFrom = "nope" }, "MAIL_FROM"},
		{"settings key too short", func(c *Config) { c.SettingsKey = "c2hvcnQ=" }, "SETTINGS_KEY"},
		{"settings key not base64", func(c *Config) { c.SettingsKey = strings.Repeat("!", 44) }, "SETTINGS_KEY"},
		{"ups test host in prod", func(c *Config) { c.UPSBaseURL = "http://localhost:9" }, "UPS_BASE_URL"},
	}
	for _, tc := range cases {
		c := prod()
		tc.change(&c)
		err := c.Validate()
		if err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%s: got %v, want error mentioning %q", tc.name, err, tc.want)
		}
	}
}

func TestList(t *testing.T) {
	got := list(" https://a.example.com/ , ,https://b.example.com")
	if len(got) != 2 || got[0] != "https://a.example.com" || got[1] != "https://b.example.com" {
		t.Fatalf("list = %q", got)
	}
}
