package service

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os/exec"
	"strings"
	"time"
)

// A short download is enough to compare paths. The window keeps the request
// inside the web server write timeout even when a profile uses several providers.
const (
	speedURL    = "https://speed.cloudflare.com/__down?bytes=20000000"
	speedWindow = 4 * time.Second
	speedLimit  = 8 << 20
)

type speedResult struct {
	Provider     string  `json:"provider"`
	Stage        string  `json:"stage"`
	Mbps         float64 `json:"mbps"`
	Bytes        int64   `json:"bytes"`
	Milliseconds int64   `json:"ms"`
	Time         int64   `json:"time"`
}

func (s *service) speedProfile(ctx context.Context, a Settings, id string) ([]speedResult, error) {
	profile, err := findProfile(a, id)
	if err != nil {
		return nil, err
	}
	addresses, results, stop, err := s.openProfileProxies(ctx, a, profile)
	if err != nil {
		return nil, err
	}
	defer stop()
	out := make([]speedResult, len(results))
	for i, addr := range addresses {
		out[i] = measureProxy(ctx, results[i], addr)
	}
	return out, nil
}

func (s *service) speedProvider(ctx context.Context, a Settings, id string) (speedResult, error) {
	if _, err := a.providerIDs(); err != nil {
		return speedResult{}, err
	}
	var provider Provider
	for _, p := range a.Providers {
		if p.ID == id {
			provider = p
			break
		}
	}
	if provider.ID == "" {
		return speedResult{}, fmt.Errorf("Choose a provider")
	}
	client, err := s.directClient(provider, a)
	if err != nil {
		return speedResult{Provider: provider.ID, Stage: err.Error(), Time: time.Now().UnixMilli()}, nil
	}
	defer client.CloseIdleConnections()
	return measureClient(ctx, provider.ID, client), nil
}

func findProfile(a Settings, id string) (Server, error) {
	if _, err := a.providerIDs(); err != nil {
		return Server{}, err
	}
	for _, p := range a.Profiles {
		if p.ID == id {
			if !p.valid() || len(p.Providers) == 0 {
				return Server{}, fmt.Errorf("Check profile credentials and provider selection")
			}
			return p, nil
		}
	}
	return Server{}, fmt.Errorf("Check profile credentials and provider selection")
}

// Start one loopback HTTP proxy per provider used by the profile. The caller
// must run the returned stop function.
func (s *service) openProfileProxies(ctx context.Context, a Settings, profile Server) ([]string, []string, func(), error) {
	config, err := buildConfig(Settings{Providers: a.Providers, Profiles: []Server{profile}, Policies: []Policy{{ID: "test", Name: "Test", Profile: profile.ID}}, Listeners: []Listener{{Name: "Test", Port: 2080, Protocol: "http", Policy: "test"}}, Iran: a.Iran, Ads: a.Ads}, s.listen)
	if err != nil {
		return nil, nil, nil, err
	}
	var in, out, rules []M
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
	var addresses, providers []string
	var sockets []net.Listener
	closeSockets := func() {
		for _, l := range sockets {
			l.Close()
		}
	}
	for _, p := range a.Providers {
		if !oneOf(p.ID, profile.Providers...) {
			continue
		}
		l, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			closeSockets()
			return nil, nil, nil, fmt.Errorf("Cannot reserve a local test port")
		}
		sockets = append(sockets, l)
		addresses = append(addresses, l.Addr().String())
		providers = append(providers, p.ID)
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
	}
	if len(providers) != len(profile.Providers) {
		closeSockets()
		return nil, nil, nil, fmt.Errorf("Choose valid providers")
	}
	data, err := json.Marshal(M{"log": M{"loglevel": "none"}, "dns": config["dns"], "inbounds": in, "outbounds": out, "routing": M{"rules": rules}})
	if err != nil {
		closeSockets()
		return nil, nil, nil, err
	}
	cmd := exec.CommandContext(ctx, s.binary, "run", "-c", "stdin:", "-format", "json")
	cmd.Stdin = bytes.NewReader(data)
	closeSockets()
	if err := startDiagnostic(cmd, addresses); err != nil {
		return nil, nil, nil, err
	}
	return addresses, providers, func() { stopDiagnostic(cmd) }, nil
}

func (s *service) directClient(p Provider, a Settings) (*http.Client, error) {
	roots, err := probeRoots()
	if err != nil {
		return nil, err
	}
	transport := &http.Transport{TLSClientConfig: &tls.Config{RootCAs: roots}, DisableKeepAlives: true, Proxy: nil}
	if s.listen == a.router().EditorIP {
		src := p.sourceIP(a.router())
		ip := net.ParseIP(src)
		if ip == nil {
			return nil, fmt.Errorf("Check the provider source address")
		}
		ln, err := net.Listen("tcp", net.JoinHostPort(src, "0"))
		if err != nil {
			return nil, fmt.Errorf("Cannot use source address %s. Add it to the container interface with the provider commands", src)
		}
		ln.Close()
		dialer := &net.Dialer{Timeout: 8 * time.Second, LocalAddr: &net.TCPAddr{IP: ip}}
		dns := p.DNS
		if dns == "" {
			dns = "1.1.1.1"
		}
		transport.DialContext = func(ctx context.Context, network, address string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(address)
			if err != nil {
				return nil, err
			}
			if net.ParseIP(host) == nil {
				resolved, err := lookupIPv4(ctx, host, dns, ip)
				if err != nil {
					return nil, err
				}
				host = resolved
			}
			return dialer.DialContext(ctx, network, net.JoinHostPort(host, port))
		}
	}
	return &http.Client{Transport: transport, Timeout: speedWindow + 8*time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}, nil
}

func lookupIPv4(ctx context.Context, host, dns string, source net.IP) (string, error) {
	resolver := &net.Resolver{PreferGo: true, Dial: func(ctx context.Context, network, _ string) (net.Conn, error) {
		d := net.Dialer{Timeout: 4 * time.Second}
		if strings.HasPrefix(network, "udp") {
			d.LocalAddr = &net.UDPAddr{IP: source}
		} else {
			d.LocalAddr = &net.TCPAddr{IP: source}
		}
		return d.DialContext(ctx, network, net.JoinHostPort(dns, "53"))
	}}
	addrs, err := resolver.LookupIP(ctx, "ip4", host)
	if err != nil || len(addrs) == 0 {
		return "", fmt.Errorf("DNS lookup failed")
	}
	return addrs[0].String(), nil
}

func measureProxy(ctx context.Context, provider, addr string) speedResult {
	roots, err := probeRoots()
	if err != nil {
		return speedResult{Provider: provider, Stage: "TLS certificate store", Time: time.Now().UnixMilli()}
	}
	transport := &http.Transport{TLSClientConfig: &tls.Config{RootCAs: roots}, Proxy: http.ProxyURL(&url.URL{Scheme: "http", Host: addr}), DisableKeepAlives: true}
	client := &http.Client{Transport: transport, Timeout: speedWindow + 8*time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	defer client.CloseIdleConnections()
	return measureURL(ctx, provider, client, speedURL)
}

func measureClient(ctx context.Context, provider string, client *http.Client) speedResult {
	return measureURL(ctx, provider, client, speedURL)
}

func measureURL(ctx context.Context, provider string, client *http.Client, target string) speedResult {
	result := speedResult{Provider: provider, Time: time.Now().UnixMilli()}
	ctx, cancel := context.WithTimeout(ctx, speedWindow+8*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		result.Stage = "Download request"
		return result
	}
	res, err := client.Do(req)
	if err != nil {
		result.Stage = speedFailure(err)
		return result
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		result.Stage = fmt.Sprintf("HTTP %d", res.StatusCode)
		return result
	}
	start := time.Now()
	deadline := start.Add(speedWindow)
	buf := make([]byte, 32*1024)
	for result.Bytes < speedLimit && time.Now().Before(deadline) {
		n, readErr := res.Body.Read(buf)
		result.Bytes += int64(n)
		if readErr != nil {
			if readErr != io.EOF && result.Bytes == 0 {
				result.Stage = "Download"
				return result
			}
			break
		}
	}
	elapsed := time.Since(start)
	result.Milliseconds = elapsed.Milliseconds()
	if result.Bytes == 0 || elapsed <= 0 {
		result.Stage = "Download"
		return result
	}
	result.Mbps = float64(result.Bytes) * 8 / elapsed.Seconds() / 1e6
	result.Stage = "OK"
	result.Time = time.Now().UnixMilli()
	return result
}

func speedFailure(err error) string {
	var unknown x509.UnknownAuthorityError
	if errors.As(err, &unknown) {
		return "TLS certificate verification"
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return "Download timed out"
	}
	var dns *net.DNSError
	if errors.As(err, &dns) || strings.Contains(err.Error(), "DNS lookup failed") {
		return "DNS lookup"
	}
	return "Download connection"
}
