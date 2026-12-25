package service

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	_ "embed"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/http/httptrace"
	"net/url"
	"os/exec"
	"sync/atomic"
	"time"
)

// The RouterOS image has no system trust store. Diagnostic HTTPS checks use
// Google Trust Services. Keep the roots with the verifier itself.
//
//go:embed gts-root-r1.crt
var probeRoot []byte

//go:embed gts-root-r4.crt
var probeRootR4 []byte

func probeRoots() (*x509.CertPool, error) {
	roots, err := x509.SystemCertPool()
	if err != nil || roots == nil {
		roots = x509.NewCertPool()
	}
	if !roots.AppendCertsFromPEM(probeRoot) || !roots.AppendCertsFromPEM(probeRootR4) {
		return nil, errors.New("TLS certificate store")
	}
	return roots, nil
}

type pathResult struct {
	Provider     string `json:"provider"`
	Stage        string `json:"stage"`
	Milliseconds int64  `json:"ms"`
	Time         int64  `json:"time"`
}

// Test one profile at a time in a separate loopback-only core. No production
// listener, balancer, health status or saved file is modified.
func (s *service) testProfile(ctx context.Context, a Settings, id string) ([]pathResult, error) {
	if _, err := a.providerIDs(); err != nil {
		return nil, err
	}
	profile, err := findProfile(a, id)
	if err != nil {
		return nil, err
	}
	addresses, providers, stop, err := s.openProfileProxies(ctx, a, profile)
	if err != nil {
		return nil, err
	}
	defer stop()
	results := make([]pathResult, len(providers))
	for i, addr := range addresses {
		results[i].Provider = providers[i]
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
	roots, err := probeRoots()
	if err != nil {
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
