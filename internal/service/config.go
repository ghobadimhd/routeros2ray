package service

import (
	"encoding/json"
	"fmt"
	"net"
	"regexp"
	"strings"
)

type M = map[string]any
type Server struct {
	Providers     []string `json:"providers,omitempty"`
	ID            string   `json:"id"`
	Name          string   `json:"name"`
	Proto         string   `json:"proto"`
	Address       string   `json:"address"`
	Port          int      `json:"port"`
	Secret        string   `json:"secret,omitempty"`
	Method        string   `json:"method,omitempty"`
	Transport     string   `json:"transport"`
	Security      string   `json:"security"`
	SNI           string   `json:"sni,omitempty"`
	Host          string   `json:"host,omitempty"`
	Path          string   `json:"path,omitempty"`
	Flow          string   `json:"flow,omitempty"`
	Username      string   `json:"username,omitempty"`
	PublicKey     string   `json:"publicKey,omitempty"`
	ShortID       string   `json:"shortId,omitempty"`
	Fingerprint   string   `json:"fingerprint,omitempty"`
	Strategy      string   `json:"strategy,omitempty"`
	Primary       string   `json:"primary,omitempty"`
	SkipFailed    bool     `json:"skipFailed,omitempty"`
	ProbeInterval int      `json:"probeInterval,omitempty"`
	ProbeTimeout  int      `json:"probeTimeout,omitempty"`
	MaxRTT        int      `json:"maxRTT,omitempty"`
	Tolerance     float64  `json:"tolerance,omitempty"`
}
type Policy struct {
	ID      string          `json:"id"`
	Name    string          `json:"name"`
	Profile string          `json:"profile"`
	Routes  []ListenerRoute `json:"routes,omitempty"`
}
type Listener struct {
	Policy string `json:"policy,omitempty"`
	// Only present in pre-v5 settings.

	Name     string          `json:"name"`
	Port     int             `json:"port"`
	Protocol string          `json:"protocol"`
	Provider string          `json:"provider,omitempty"`
	Profile  string          `json:"profile,omitempty"`
	Routes   []ListenerRoute `json:"routes,omitempty"`
}
type Settings struct {
	Version          int        `json:"version"`
	DisabledDefaults []string   `json:"disabledDefaults,omitempty"` // old files only
	Providers        []Provider `json:"providers,omitempty"`
	Profiles         []Server   `json:"profiles"`
	Policies         []Policy   `json:"policies"`
	Listeners        []Listener `json:"listeners"`
	Iran             bool       `json:"iran"`
	Ads              bool       `json:"ads"`
	QUIC             bool       `json:"quic"`
	Torrent          bool       `json:"torrent"`
	DirectProvider   string     `json:"directProvider,omitempty"`
	Router           Router     `json:"router,omitempty"`
}

var idPattern = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,48}$`)
var uuidPattern = regexp.MustCompile(`(?i)^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)
var realityKey = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)
var shortID = regexp.MustCompile(`^([a-fA-F0-9]{2}){0,8}$`)
var hostPattern = regexp.MustCompile(`(?i)^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$`)

func hostname(s string) bool { return len(s) <= 253 && hostPattern.MatchString(s) }
func oneOf(s string, choices ...string) bool {
	for _, c := range choices {
		if s == c {
			return true
		}
	}
	return false
}
func label(s string) bool { return len(s) > 0 && len(s) <= 160 && !strings.ContainsAny(s, "\x00\r\n") }
func (p Server) valid() bool {
	if !idPattern.MatchString(p.ID) || !label(p.Name) || !hostname(p.Address) || p.Port < 1 || p.Port > 65535 || p.Secret == "" && !oneOf(p.Proto, "socks", "http") || len(p.Secret) > 512 || strings.ContainsAny(p.Secret, "\x00\r\n") {
		return false
	}
	if !oneOf(p.Proto, "vmess", "vless", "trojan", "shadowsocks", "socks", "http", "hysteria") || !oneOf(p.Transport, "tcp", "ws", "grpc", "hysteria", "httpupgrade", "xhttp") || !oneOf(p.Security, "none", "tls", "reality") {
		return false
	}
	if (p.Proto == "hysteria") != (p.Transport == "hysteria") || p.Proto == "hysteria" && p.Security != "tls" {
		return false
	}
	if oneOf(p.Proto, "socks", "http") && (p.Transport != "tcp" || (p.Username == "") != (p.Secret == "") || len(p.Username) > 256) {
		return false
	}
	if p.Security == "reality" && (p.Proto != "vless" || !oneOf(p.Transport, "tcp", "grpc", "xhttp") || !realityKey.MatchString(p.PublicKey) || !shortID.MatchString(p.ShortID) || p.SNI == "") {
		return false
	}
	if p.Proto == "vmess" || p.Proto == "vless" {
		if !uuidPattern.MatchString(p.Secret) {
			return false
		}
	}
	if p.Proto == "vless" && p.Security == "none" || p.Proto == "trojan" && p.Security != "tls" {
		return false
	}
	if p.Proto == "shadowsocks" && !oneOf(p.Method, "2022-blake3-aes-128-gcm", "2022-blake3-aes-256-gcm", "2022-blake3-chacha20-poly1305", "aes-128-gcm", "aes-256-gcm", "chacha20-ietf-poly1305", "xchacha20-ietf-poly1305") {
		return false
	}
	if p.Proto == "vmess" && !oneOf(p.Method, "", "auto", "aes-128-gcm", "chacha20-poly1305", "none", "zero") {
		return false
	}
	if oneOf(p.Transport, "ws", "httpupgrade", "xhttp") && (!strings.HasPrefix(p.Path, "/") || strings.ContainsAny(p.Path, " \r\n\t#")) {
		return false
	}
	if len(p.Path) > 1024 || p.Host != "" && !hostname(p.Host) || p.SNI != "" && !hostname(p.SNI) || p.Fingerprint != "" && !idPattern.MatchString(p.Fingerprint) {
		return false
	}
	if p.Flow != "" && (p.Flow != "xtls-rprx-vision" || p.Proto != "vless" || p.Transport != "tcp") {
		return false
	}
	return true
}
func (p Server) outbound(provider, source string) M {
	settings := M{"address": p.Address, "port": p.Port}
	switch p.Proto {
	case "vmess":
		settings["id"] = p.Secret
		settings["security"] = p.Method
		if p.Method == "" {
			settings["security"] = "auto"
		}
	case "vless":
		settings["id"] = p.Secret
		settings["encryption"] = "none"
		if p.Flow != "" {
			settings["flow"] = p.Flow
		}
	case "http", "socks":
		if p.Username != "" {
			settings["user"] = p.Username
			settings["pass"] = p.Secret
		}
	case "hysteria":
		settings["version"] = 2
	case "shadowsocks":
		settings["password"] = p.Secret
		settings["method"] = p.Method
	case "trojan":
		settings["password"] = p.Secret
	}
	stream := M{"network": p.Transport, "security": p.Security, "sockopt": M{"domainStrategy": "ForceIPv4"}}
	if p.Security == "tls" {
		tls := M{"serverName": p.SNI}
		if p.SNI == "" {
			tls["serverName"] = p.Address
		}
		if p.Fingerprint != "" {
			tls["fingerprint"] = p.Fingerprint
		}
		stream["tlsSettings"] = tls
	}
	if p.Security == "reality" {
		fp := p.Fingerprint
		if fp == "" {
			fp = "chrome"
		}
		stream["realitySettings"] = M{"fingerprint": fp, "serverName": p.SNI, "password": p.PublicKey, "shortId": p.ShortID}
	}
	if p.Transport == "hysteria" {
		stream["hysteriaSettings"] = M{"version": 2, "auth": p.Secret}
	}
	if oneOf(p.Transport, "httpupgrade", "xhttp") {
		stream[p.Transport+"Settings"] = M{"host": p.Host, "path": p.Path}
	}
	if p.Transport == "ws" {
		ws := M{"path": p.Path, "host": p.Host}
		if p.Host == "" {
			ws["host"] = p.Address
		}
		stream["wsSettings"] = ws
	}
	if p.Transport == "grpc" {
		stream["grpcSettings"] = M{"serviceName": strings.TrimPrefix(p.Path, "/"), "authority": p.Host}
	}
	return M{"protocol": p.Proto, "tag": "p-" + p.ID + "-lte" + provider, "sendThrough": source, "settings": settings, "streamSettings": stream, "mux": M{"enabled": false}}
}
func rule(k, v string) M { return M{"type": "field", "inboundTag": []string{k}, "outboundTag": v} }

const containerIP = "172.31.208.2"

func compile(s Settings) ([]byte, error) {
	return compileBound(s, containerIP)
}

func compileBound(s Settings, listen string) ([]byte, error) {
	config, err := buildConfig(s, listen)
	if err != nil {
		return nil, err
	}
	return json.MarshalIndent(config, "", "  ")
}

func buildConfig(s Settings, listen string) (M, error) {
	// A local loopback listener uses the host routing table for outgoing traffic.
	source := func(p Provider) string {
		if listen != s.router().EditorIP {
			return ""
		}
		return p.sourceIP(s.router())
	}
	if len(s.Profiles) > 320 || len(s.Policies) > 64 || len(s.Listeners) < 1 || len(s.Listeners) > 16 {
		return nil, fmt.Errorf("Use 1–16 listeners and up to 64 policies and 320 profiles")
	}
	ids, err := s.providerIDs()
	if err != nil {
		return nil, err
	}
	profiles := map[string]Server{}
	for i, p := range s.Profiles {
		if !p.valid() || profiles[p.ID].ID != "" {
			return nil, fmt.Errorf("Invalid or duplicate profile %d. Check its protocol, transport and credentials", i+1)
		}
		if len(p.Providers) == 0 {
			return nil, fmt.Errorf("Choose providers for %s", p.Name)
		}
		if err := p.checkStrategy(); err != nil {
			return nil, err
		}
		seen := map[string]bool{}
		for _, id := range p.Providers {
			if !oneOf(id, ids...) || seen[id] {
				return nil, fmt.Errorf("Invalid provider for %s", p.Name)
			}
			seen[id] = true
		}
		profiles[p.ID] = p
	}
	if len(ids) == 0 {
		return nil, fmt.Errorf("Add at least one provider")
	}
	policies := map[string]Policy{}
	for _, policy := range s.Policies {
		if !idPattern.MatchString(policy.ID) || !label(policy.Name) || policies[policy.ID].ID != "" || profiles[policy.Profile].ID == "" || len(policy.Routes) > maxListenerRoutes {
			return nil, fmt.Errorf("Check policy %q and its default profile", policy.Name)
		}
		for i, r := range policy.Routes {
			if _, err := r.matches(); err != nil {
				return nil, fmt.Errorf("Policy %s, rule %d: %w", policy.Name, i+1, err)
			}
			id, ok := strings.CutPrefix(r.Target, "profile:")
			if r.Target != "direct" && (!ok || profiles[id].ID == "") {
				return nil, fmt.Errorf("Policy %s, rule %d: choose a valid target", policy.Name, i+1)
			}
		}
		policies[policy.ID] = policy
	}
	primary := ids[0]
	direct, err := s.directProvider()
	if err != nil {
		return nil, err
	}
	out := []M{{"tag": "block", "protocol": "blackhole"}, {"tag": "direct", "protocol": "freedom", "sendThrough": source(direct), "streamSettings": M{"sockopt": M{"domainStrategy": "UseIPv4"}}}}
	dns := M{"queryStrategy": "UseIPv4"}
	resolvers, rules := []M{}, []M{}
	for i, p := range s.Providers {
		address := p.DNS
		if address == "" {
			switch i {
			case 0:
				address = "1.1.1.1"
			case 1:
				address = "9.9.9.10"
			default:
				continue
			}
		}
		inTag, outTag := "dns-via"+p.ID, "dns-egress"+p.ID
		resolvers = append(resolvers, M{"address": address, "tag": inTag})
		out = append(out, M{"tag": outTag, "protocol": "freedom", "sendThrough": source(p)})
		rules = append(rules, rule(inTag, outTag))
	}
	primaryDNS := s.Providers[0].DNS
	if primaryDNS == "" {
		primaryDNS = "8.8.8.8"
		if len(ids) == 1 {
			resolvers = append(resolvers, M{"address": "9.9.9.10", "tag": "dns-via" + primary})
		}
	}
	if s.Iran {
		resolvers = append(resolvers, M{"address": primaryDNS, "tag": "dns-via" + primary, "domains": []string{"geosite:ir"}, "expectedIPs": []string{"geoip:ir"}})
	}
	if s.Ads {
		dns["hosts"] = M{"geosite:category-ads-all": "127.0.0.1"}
	}
	if s.QUIC {
		rules = append(rules, M{"type": "field", "network": "udp", "port": "443", "outboundTag": "block"})
	}
	if s.Ads {
		rules = append(rules, M{"type": "field", "domain": []string{"geosite:category-ads-all"}, "outboundTag": "block"})
	}
	in := []M{}
	balances := []M{}
	ports := map[int]bool{}
	used := map[string]bool{}
	balanced := map[string]bool{}
	domains := map[string]bool{}
	observe, burst := []string{}, []string{}
	observeInterval, burstInterval, burstTimeout := 0, 0, 0
	resolveProfile := func(p Server) (string, string) {
		if !domains[p.Address] && net.ParseIP(p.Address) == nil {
			domains[p.Address] = true
			resolvers = append(resolvers, M{"address": primaryDNS, "tag": "dns-via" + primary, "domains": []string{"full:" + p.Address}, "skipFallback": true})
		}
		tags := []string{}
		for _, path := range s.Providers {
			provider := path.ID
			if !oneOf(provider, p.Providers...) {
				continue
			}
			tag := outboundTag(p.ID, provider)
			if !used[tag] {
				out = append(out, p.outbound(provider, source(path)))
				used[tag] = true
			}
			tags = append(tags, tag)
		}
		if len(tags) > 1 {
			balancer := "balance-" + p.ID
			if !balanced[balancer] {
				balances = append(balances, profileBalancer(p, tags))
				balanced[balancer] = true
				if p.needsObservatory() {
					observe = appendUnique(observe, tags...)
					observeInterval, _ = mergeProbe(observeInterval, 0, p.probeInterval(), p.probeTimeout())
				}
				if p.needsBurst() {
					burst = appendUnique(burst, tags...)
					burstInterval, burstTimeout = mergeProbe(burstInterval, burstTimeout, p.probeInterval(), p.probeTimeout())
				}
			}
			return "balancerTag", balancer
		}
		return "outboundTag", tags[0]
	}
	fallback := []M{}
	for _, l := range s.Listeners {
		policy, ok := policies[l.Policy]
		if !ok || !label(l.Name) || l.Port < 2080 || l.Port > 2095 || ports[l.Port] || !oneOf(l.Protocol, "socks", "mixed", "http") || l.Profile != "" || l.Provider != "" || len(l.Routes) > 0 {
			return nil, fmt.Errorf("Check listener %d, its policy and unique port (2080–2095)", l.Port)
		}
		ports[l.Port] = true
		inTag := fmt.Sprintf("lan-%d", l.Port)
		opts := M{}
		if l.Protocol != "http" {
			opts = M{"auth": "noauth", "udp": true, "ip": s.router().LANAddress}
		}
		in = append(in, M{"tag": inTag, "listen": listen, "port": l.Port, "protocol": l.Protocol, "settings": opts, "sniffing": M{"enabled": true, "destOverride": []string{"http", "tls"}, "routeOnly": len(policy.Routes) > 0}})
		for _, rule := range policy.Routes {
			matches, _ := rule.matches()
			key, value := "outboundTag", "direct"
			if rule.Target != "direct" {
				key, value = resolveProfile(profiles[strings.TrimPrefix(rule.Target, "profile:")])
			}
			rules = append(rules, M{"type": "field", "inboundTag": []string{inTag}, rule.Kind: matches, key: value})
		}
		key, value := resolveProfile(profiles[policy.Profile])
		fallback = append(fallback, M{"type": "field", "inboundTag": []string{inTag}, key: value})
	}
	bypass := []M{}
	if s.Torrent {
		bypass = append(bypass, M{"type": "field", "protocol": []string{"bittorrent"}, "outboundTag": "direct"})
	}
	bypass = append(bypass, M{"type": "field", "ip": []string{"8.8.8.8", "geoip:private"}, "outboundTag": "direct"}, M{"type": "field", "domain": []string{"geosite:private"}, "outboundTag": "direct"})
	if s.Iran {
		bypass = append(bypass, M{"type": "field", "domain": []string{"geosite:ir"}, "outboundTag": "direct"}, M{"type": "field", "ip": []string{"geoip:ir"}, "outboundTag": "direct"})
	}
	rules = append(rules, bypass...)
	rules = append(rules, fallback...)
	dns["servers"] = resolvers
	if listen != s.router().EditorIP {
		dns["servers"] = []string{"localhost"}
		for _, o := range out {
			delete(o, "sendThrough")
		}
	}
	routing := M{"domainStrategy": "IPOnDemand", "rules": rules}
	config := M{"log": M{"loglevel": "warning"}, "dns": dns, "inbounds": in, "outbounds": out, "routing": routing}
	if len(balances) > 0 {
		routing["balancers"] = balances
	}
	if len(observe) > 0 {
		config["observatory"] = M{"subjectSelector": observe, "probeUrl": probeURL, "probeInterval": fmt.Sprintf("%ds", observeInterval), "enableConcurrency": true}
	}
	if len(burst) > 0 {
		config["burstObservatory"] = M{"subjectSelector": burst, "pingConfig": M{"destination": probeURL, "interval": fmt.Sprintf("%ds", burstInterval), "timeout": fmt.Sprintf("%ds", burstTimeout), "sampling": 3, "httpMethod": "GET"}}
	}
	return config, nil
}
