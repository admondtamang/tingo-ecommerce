package config

import (
	"strings"
	"testing"
)

func TestCheckSessionSecret(t *testing.T) {
	long := strings.Repeat("x", MinSessionSecret)
	cases := []struct {
		name string
		cfg  Config
		ok   bool
	}{
		{"dev sign-in, no secret", Config{DevLogin: true}, true},
		{"no secret", Config{}, false},
		{"short secret", Config{SessionSecret: "short"}, false},
		{"long secret", Config{SessionSecret: long}, true},
	}
	for _, c := range cases {
		if err := c.cfg.CheckSessionSecret(); (err == nil) != c.ok {
			t.Errorf("%s: err = %v, want ok=%v", c.name, err, c.ok)
		}
	}
}
