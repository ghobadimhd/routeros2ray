package studio

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/http/httptrace"
	"net/url"
	"os/exec"
	"strings"
	"sync/atomic"
	"time"
)

// The RouterOS image has no system trust store. The fixed diagnostic endpoint
// uses Google Trust Services. Keep the root with the verifier itself.
//
//go:embed gts-root-r1.crt
var probeRoot []byte

type pathResult struct {
	Provider     string `json:"provider"`
	Stage        string `json:"stage"`
	Milliseconds int64  `json:"ms"`
	Time         int64  `json:"time"`
}

// Test one profile at a time in a separate loopback-only core. No production
// listener, balancer, health status or saved file is modified.
func (s *studio) testProfile(ctx context.Context, a Settings, id string) ([]pathResult, error) {
	if _, err := a.providerIDs(); err != nil {
		return nil, err
	}
	var profile Server
	for _, p := range a.Profiles {
		if p.ID == id {
			profile = p
			break
		}
	}
	if !profile.valid() || len(profile.Providers) == 0 {
		return nil, fmt.Errorf("Check profile credentials and provider selection")
	}
	var in, out, rules []M
	// Use the same DNS selection and resolver routes as production.
	config, err := buildConfig(Settings{Providers: a.Providers, Profiles: []Server{profile}, Policies: []Policy{{ID: "test", Name: "Test", Profile: id}}, Listeners: []Listener{{Name: "Test", Port: 2080, Protocol: "http", Policy: "test"}}, Iran: a.Iran, Ads: a.Ads}, s.listen)
	if err != nil {
		return nil, err
	}
	for _, o := range config["outbounds"].([]M) {
		if strings.HasPrefix(o["tag"].(string), "dns-egress") {
			out = append(out, o)
		}
	}
	for _, r := range config["routing"].(M)["rules"].([]M) {
		if tag, ok := r["outboundTag"].(string); ok && strings.HasPrefix(tag, "dns-egress") {
			rules = append(rules, r)
		}
	}
	var addresses []string
	var results []pathResult
	var sockets []net.Listener
	defer func() {
		for _, l := range sockets {
			l.Close()
		}
	}()
	for _, p := range a.Providers {
		if !oneOf(p.ID, profile.Providers...) {
			continue
		}
		l, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			return nil, fmt.Errorf("Cannot reserve a local test port")
		}
		sockets = append(sockets, l)
		addresses = append(addresses, l.Addr().String())
		tag := "test-" + p.ID
		in = append(in, M{"tag": tag, "protocol": "http", "listen": "127.0.0.1", "port": l.Addr().(*net.TCPAddr).Port})
		src := p.sourceIP(a.router())
		if s.listen != a.router().EditorIP {
			src = ""
		}
		outbound := profile.outbound(p.ID, src)
		if src == "" {
			delete(outbound, "sendThrough")
		}
		out = append(out, outbound)
		rules = append(rules, rule(tag, outbound["tag"].(string)))
		results = append(results, pathResult{Provider: p.ID})
	}
	if len(results) != len(profile.Providers) {
		return nil, fmt.Errorf("Choose valid providers")
	}
	data, err := json.Marshal(M{"log": M{"loglevel": "none"}, "dns": config["dns"], "inbounds": in, "outbounds": out, "routing": M{"rules": rules}})
	if err != nil {
		return nil, err
	}
	cmd := exec.CommandContext(ctx, s.binary, "run", "-c", "stdin:", "-format", "json")
	cmd.Stdin = bytes.NewReader(data)
	for _, l := range sockets {
		l.Close()
	}
	if err := startDiagnostic(cmd, addresses); err != nil {
		return nil, err
	}
	defer stopDiagnostic(cmd)
	for i, addr := range addresses {
		results[i].check(ctx, addr)
	}
	return results, nil
}

func stopDiagnostic(cmd *exec.Cmd) {
	cmd.Process.Kill()
	cmd.Wait()
}

func startDiagnostic(cmd *exec.Cmd, addresses []string) error {
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("Cannot start the diagnostic core")
	}
	for _, addr := range addresses {
		for n := 0; n < 40; n++ {
			c, err := net.DialTimeout("tcp", addr, 100*time.Millisecond)
			if err == nil {
				c.Close()
				break
			}
			if n == 39 {
				stopDiagnostic(cmd)
				return fmt.Errorf("Diagnostic core did not open its local ports")
			}
			time.Sleep(50 * time.Millisecond)
		}
	}
	return nil
}

func (r *pathResult) check(ctx context.Context, addr string) {
	start := time.Now()
	defer func() { r.Milliseconds = time.Since(start).Milliseconds(); r.Time = time.Now().UnixMilli() }()
	var stage atomic.Int32
	roots, err := x509.SystemCertPool()
	if err != nil {
		roots = x509.NewCertPool()
	}
	if !roots.AppendCertsFromPEM(probeRoot) {
		r.Stage = "TLS certificate store"
		return
	}
	transport := &http.Transport{TLSClientConfig: &tls.Config{RootCAs: roots}, Proxy: http.ProxyURL(&url.URL{Scheme: "http", Host: addr}), DisableKeepAlives: true}
	defer transport.CloseIdleConnections()
	client := http.Client{Transport: transport, Timeout: 7 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	trace := &httptrace.ClientTrace{
		TLSHandshakeStart: func() { stage.Store(1) },
		TLSHandshakeDone: func(_ tls.ConnectionState, err error) {
			if err == nil {
				stage.Store(2)
			}
		},
	}
	req, _ := http.NewRequestWithContext(httptrace.WithClientTrace(ctx, trace), "GET", "https://www.gstatic.com/generate_204", nil)
	res, err := client.Do(req)
	if err != nil {
		r.Stage = []string{"Proxy connection", "TLS handshake", "HTTPS response"}[stage.Load()]
		var unknown x509.UnknownAuthorityError
		if errors.As(err, &unknown) {
			r.Stage = "TLS certificate verification"
		}
		return
	}
	res.Body.Close()
	if res.StatusCode == 204 {
		r.Stage = "OK"
	} else {
		r.Stage = fmt.Sprintf("HTTP %d", res.StatusCode)
	}
}
