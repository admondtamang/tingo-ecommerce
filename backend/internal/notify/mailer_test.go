package notify

import (
	"bufio"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/admondtamang/simple-ecommerce/backend/internal/config"
)

// fakeSMTP is a minimal SMTP server for mailer tests.
type fakeSMTP struct {
	ln        net.Listener
	cert      tls.Certificate
	startTLS  bool // advertise STARTTLS
	implicit  bool // TLS from the first byte
	mu        sync.Mutex
	auth      string // decoded AUTH PLAIN payload
	delivered bool
	tlsUsed   bool
}

func newFakeSMTP(t *testing.T, startTLS, implicit bool) (*fakeSMTP, *x509.CertPool) {
	t.Helper()
	// Borrow httptest's self-signed localhost certificate.
	hs := httptest.NewUnstartedServer(http.NotFoundHandler())
	hs.StartTLS()
	t.Cleanup(hs.Close)
	pool := x509.NewCertPool()
	pool.AddCert(hs.Certificate())

	f := &fakeSMTP{cert: hs.TLS.Certificates[0], startTLS: startTLS, implicit: implicit}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	if implicit {
		ln = tls.NewListener(ln, &tls.Config{Certificates: []tls.Certificate{f.cert}})
	}
	f.ln = ln
	t.Cleanup(func() { _ = ln.Close() })
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go f.serve(c)
		}
	}()
	return f, pool
}

func (f *fakeSMTP) serve(conn net.Conn) {
	defer conn.Close()
	_, encrypted := conn.(*tls.Conn)
	r := bufio.NewReader(conn)
	say := func(s string) { _, _ = conn.Write([]byte(s + "\r\n")) }
	say("220 fake ESMTP")
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			return
		}
		cmd := strings.ToUpper(strings.TrimSpace(line))
		switch {
		case strings.HasPrefix(cmd, "EHLO"):
			if f.startTLS && !encrypted {
				say("250-fake")
				say("250-STARTTLS")
			} else {
				say("250-fake")
			}
			say("250 AUTH PLAIN")
		case cmd == "STARTTLS":
			say("220 go ahead")
			tc := tls.Server(conn, &tls.Config{Certificates: []tls.Certificate{f.cert}})
			if tc.Handshake() != nil {
				return
			}
			conn, r, encrypted = tc, bufio.NewReader(tc), true
		case strings.HasPrefix(cmd, "AUTH PLAIN"):
			raw, _ := base64.StdEncoding.DecodeString(strings.TrimSpace(line[len("AUTH PLAIN"):]))
			f.mu.Lock()
			f.auth = string(raw)
			f.mu.Unlock()
			say("235 ok")
		case strings.HasPrefix(cmd, "MAIL"), strings.HasPrefix(cmd, "RCPT"), cmd == "RSET", cmd == "NOOP":
			say("250 ok")
		case cmd == "DATA":
			say("354 go")
			for {
				l, err := r.ReadString('\n')
				if err != nil {
					return
				}
				if l == ".\r\n" {
					break
				}
			}
			f.mu.Lock()
			f.delivered, f.tlsUsed = true, encrypted
			f.mu.Unlock()
			say("250 queued")
		case cmd == "QUIT":
			say("221 bye")
			return
		default:
			say("502 unknown")
		}
	}
}

func (f *fakeSMTP) result() (delivered, tlsUsed bool, auth string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.delivered, f.tlsUsed, f.auth
}

func TestSMTPMailerTLSModes(t *testing.T) {
	msg := Message{To: "buyer@example.com", Subject: "Hi", Text: "hello", HTML: "<p>hello</p>"}
	cases := []struct {
		name              string
		offerSTARTTLS     bool
		implicit          bool
		mode              string
		user              string
		wantErr           string
		wantTLS, wantAuth bool
	}{
		{name: "starttls with auth", offerSTARTTLS: true, mode: config.SMTPTLSStartTLS, user: "apikey", wantTLS: true, wantAuth: true},
		{name: "starttls required but not offered", mode: config.SMTPTLSStartTLS, wantErr: "does not offer STARTTLS"},
		{name: "implicit tls with auth", implicit: true, mode: config.SMTPTLSImplicit, user: "apikey", wantTLS: true, wantAuth: true},
		{name: "auto, plain relay (Mailpit)", mode: config.SMTPTLSAuto},
		{name: "auto upgrades when offered", offerSTARTTLS: true, mode: config.SMTPTLSAuto, wantTLS: true},
		{name: "credentials never sent in clear", mode: config.SMTPTLSAuto, user: "apikey", wantErr: "without TLS"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			srv, pool := newFakeSMTP(t, tc.offerSTARTTLS, tc.implicit)
			m := &SMTPMailer{
				Addr: srv.ln.Addr().String(), From: "TINGO <orders@example.com>",
				TLS: tc.mode, Username: tc.user, Password: "secret-for-test",
				Timeout:   5 * time.Second,
				TLSConfig: &tls.Config{RootCAs: pool, ServerName: "example.com", MinVersion: tls.VersionTLS12},
			}
			err := m.Send(context.Background(), msg)
			delivered, tlsUsed, auth := srv.result()
			if tc.wantErr != "" {
				if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
					t.Fatalf("err = %v, want %q", err, tc.wantErr)
				}
				if delivered || auth != "" {
					t.Fatalf("delivered=%v auth=%q after a refused send", delivered, auth)
				}
				return
			}
			if err != nil {
				t.Fatalf("send: %v", err)
			}
			if !delivered || tlsUsed != tc.wantTLS {
				t.Fatalf("delivered=%v tls=%v, want tls=%v", delivered, tlsUsed, tc.wantTLS)
			}
			if got := auth == "\x00apikey\x00secret-for-test"; got != tc.wantAuth {
				t.Fatalf("auth = %q, want auth %v", auth, tc.wantAuth)
			}
		})
	}
}
