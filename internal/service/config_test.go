package service

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func sample() Settings {
	p := Server{ID: "test", Name: "Example", Proto: "vmess", Address: "example.org", Port: 443, Secret: "8a2eb231-6434-4a63-9c2c-dd477a8bc640", Transport: "ws", Security: "tls", Path: "/ws"}
	return Settings{Version: 4, Providers: []Provider{
		{ID: "wan2", Name: "Cable", Interface: "ether2", Gateway: "192.168.10.1", WAN: "192.168.10.2"},
		{ID: "wan3", Name: "Cellular", Interface: "ether4", Gateway: "192.168.11.1", WAN: "192.168.11.2"},
		{ID: "wan4", Name: "Fiber", Interface: "ether3", Gateway: "192.168.8.1", WAN: "192.168.8.2"},
	}, Profiles: []Server{p}, Listeners: []Listener{{Name: "A", Port: 2080, Protocol: "socks", Provider: "wan3", Profile: p.ID}, {Name: "B", Port: 2081, Protocol: "http", Provider: "wan4", Profile: p.ID}, {Name: "Group", Port: 2082, Protocol: "mixed", Provider: "all", Profile: p.ID}}}
}
func compileOld(s Settings) ([]byte, error) {
	s.Profiles = slices.Clone(s.Profiles)
	s.Listeners = slices.Clone(s.Listeners)
	if err := s.upgrade(); err != nil {
		return nil, err
	}
	return compile(s)
}
func TestSharedPolicy(t *testing.T) {
	a := sample()
	if err := a.upgrade(); err != nil {
		t.Fatal(err)
	}
	a.Listeners[1].Policy = a.Listeners[0].Policy
	a.Profiles[0].Providers = []string{"wan2", "wan4"}
	a.Policies[0].Routes = []ListenerRoute{{Kind: "domain", Match: "example.com", Target: "profile:" + a.Policies[1].Profile}}
	b, err := compile(a)
	if err != nil {
		t.Fatal(err)
	}
	var result struct {
		Routing struct {
			Rules []struct {
				InboundTag               []string
				OutboundTag, BalancerTag string
			}
			Balancers []struct {
				Tag      string
				Selector []string
			}
		}
	}
	if err = json.Unmarshal(b, &result); err != nil {
		t.Fatal(err)
	}
	found := 0
	for _, r := range result.Routing.Rules {
		if r.OutboundTag == "p-variant-1-ltewan4" {
			found++
		}
	}
	if found != 2 {
		t.Fatal("Shared rules must use the target profile's provider")
	}
	for _, bal := range result.Routing.Balancers {
		if bal.Tag == "balance-test" && strings.Join(bal.Selector, ",") != "p-test-ltewan2,p-test-ltewan4" {
			t.Fatal("Wrong subset")
		}
	}
	a.Listeners[0].Policy = "missing"
	if _, err := compile(a); err == nil {
		t.Fatal("Accepted missing policy")
	}
}
func TestProviderBindings(t *testing.T) {
	b, err := compileOld(sample())
	if err != nil {
		t.Fatal(err)
	}
	var cfg struct {
		Observatory json.RawMessage
		Outbounds   []struct{ Tag, SendThrough string }
		Routing     struct {
			Rules []struct {
				InboundTag               []string
				OutboundTag, BalancerTag string
			}
			Balancers []struct {
				Tag         string
				Selector    []string
				FallbackTag string
				Strategy    struct{ Type string }
			}
		}
	}
	if err = json.Unmarshal(b, &cfg); err != nil {
		t.Fatal(err)
	}
	sources := map[string]string{}
	for _, o := range cfg.Outbounds {
		sources[o.Tag] = o.SendThrough
	}
	for _, r := range cfg.Routing.Rules {
		if len(r.InboundTag) == 0 {
			continue
		}
		switch r.InboundTag[0] {
		case "lan-2080":
			if sources[r.OutboundTag] != "172.31.208.3" {
				t.Fatal("wan3 mapping")
			}
		case "lan-2081":
			if sources[r.OutboundTag] != "172.31.208.4" {
				t.Fatal("custom mapping")
			}
		}
	}
	if len(cfg.Routing.Balancers) != 1 || len(cfg.Routing.Balancers[0].Selector) != 3 {
		t.Fatal("Wrong balance groups")
	}
	balancer := cfg.Routing.Balancers[0]
	if balancer.Strategy.Type != "roundRobin" || balancer.FallbackTag != "" || cfg.Observatory != nil {
		t.Fatal("Round robin must work without an external health check")
	}
}

func TestProfileStrategies(t *testing.T) {
	compileStrategy := func(t *testing.T, change func(*Server)) (map[string]any, Settings) {
		t.Helper()
		a := sample()
		if err := a.upgrade(); err != nil {
			t.Fatal(err)
		}
		a.Profiles[0].Providers = []string{"wan2", "wan3", "wan4"}
		change(&a.Profiles[0])
		b, err := compile(a)
		if err != nil {
			t.Fatal(err)
		}
		var cfg map[string]any
		if err := json.Unmarshal(b, &cfg); err != nil {
			t.Fatal(err)
		}
		return cfg, a
	}
	findBalancer := func(t *testing.T, cfg map[string]any) map[string]any {
		t.Helper()
		routing := cfg["routing"].(map[string]any)
		bals := routing["balancers"].([]any)
		for _, item := range bals {
			bal := item.(map[string]any)
			if bal["tag"] == "balance-test" || bal["tag"] == "balance-variant-3" {
				return bal
			}
		}
		t.Fatal("missing profile balancer")
		return nil
	}
	t.Run("random", func(t *testing.T) {
		cfg, _ := compileStrategy(t, func(p *Server) { p.Strategy = "random" })
		bal := findBalancer(t, cfg)
		if bal["strategy"].(map[string]any)["type"] != "random" || cfg["observatory"] != nil {
			t.Fatalf("random balancer %+v", bal)
		}
	})
	t.Run("skip failed", func(t *testing.T) {
		cfg, _ := compileStrategy(t, func(p *Server) { p.SkipFailed = true })
		bal := findBalancer(t, cfg)
		if bal["fallbackTag"] == "" || cfg["observatory"] == nil {
			t.Fatal("skip failed needs observatory and a fallback")
		}
	})
	t.Run("least ping", func(t *testing.T) {
		cfg, _ := compileStrategy(t, func(p *Server) { p.Strategy = "leastPing"; p.ProbeInterval = 15 })
		bal := findBalancer(t, cfg)
		obs := cfg["observatory"].(map[string]any)
		if bal["strategy"].(map[string]any)["type"] != "leastPing" || obs["probeInterval"] != "15s" {
			t.Fatalf("least ping %+v %+v", bal, obs)
		}
	})
	t.Run("least load", func(t *testing.T) {
		cfg, _ := compileStrategy(t, func(p *Server) {
			p.Strategy = "leastLoad"
			p.MaxRTT = 800
			p.Tolerance = 0.4
			p.ProbeTimeout = 3
		})
		bal := findBalancer(t, cfg)
		settings := bal["strategy"].(map[string]any)["settings"].(map[string]any)
		burst := cfg["burstObservatory"].(map[string]any)["pingConfig"].(map[string]any)
		if bal["strategy"].(map[string]any)["type"] != "leastLoad" || settings["maxRTT"] != "800ms" || settings["tolerance"] != 0.4 || burst["timeout"] != "3s" {
			t.Fatalf("least load %+v %+v", settings, burst)
		}
	})
	t.Run("active backup", func(t *testing.T) {
		cfg, a := compileStrategy(t, func(p *Server) {
			p.Strategy = "activeBackup"
			p.Primary = "wan3"
			p.MaxRTT = 600
		})
		bal := findBalancer(t, cfg)
		primary := outboundTag(a.Profiles[0].ID, "wan3")
		settings := bal["strategy"].(map[string]any)["settings"].(map[string]any)
		if bal["fallbackTag"] != primary || settings["expected"] != float64(1) || settings["maxRTT"] != "600ms" {
			t.Fatalf("active backup %+v", bal)
		}
		costs := settings["costs"].([]any)
		if len(costs) != 2 {
			t.Fatalf("expected backup costs, got %+v", costs)
		}
	})
	a := sample()
	if err := a.upgrade(); err != nil {
		t.Fatal(err)
	}
	a.Profiles[0].Strategy = "bonding"
	if _, err := compile(a); err == nil {
		t.Fatal("accepted unknown strategy")
	}
	a.Profiles[0].Strategy = "activeBackup"
	a.Profiles[0].Primary = "wan2"
	a.Profiles[0].Providers = []string{"wan3"}
	if _, err := compile(a); err == nil {
		t.Fatal("accepted a default provider outside the profile")
	}
}
func TestCustomProviderSource(t *testing.T) {
	a := sample()
	a.Providers[0].Source = "172.31.208.6"
	a.Providers[1].Source = "172.31.208.2"
	b, err := compileOld(a)
	if err != nil {
		t.Fatal(err)
	}
	var cfg struct {
		Inbounds  []struct{ Listen string }
		Outbounds []struct{ Tag, SendThrough string }
	}
	if err := json.Unmarshal(b, &cfg); err != nil {
		t.Fatal(err)
	}
	sources := map[string]string{}
	for _, o := range cfg.Outbounds {
		sources[o.Tag] = o.SendThrough
	}
	for tag, want := range map[string]string{
		"direct": "172.31.208.6", "dns-egresswan2": "172.31.208.6", "p-variant-2-ltewan2": "172.31.208.6",
		"dns-egresswan3": "172.31.208.2", "p-test-ltewan3": "172.31.208.2",
	} {
		if sources[tag] != want {
			t.Errorf("%s uses %s, want %s", tag, sources[tag], want)
		}
	}
	a.DirectProvider = "wan3"
	b, err = compileOld(a)
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(b, &cfg); err != nil {
		t.Fatal(err)
	}
	sources = map[string]string{}
	for _, o := range cfg.Outbounds {
		sources[o.Tag] = o.SendThrough
	}
	if sources["direct"] != "172.31.208.2" {
		t.Fatalf("Direct uses %s, want the selected provider source", sources["direct"])
	}
	a.DirectProvider = "missing"
	if _, err := compileOld(a); err == nil {
		t.Fatal("Accepted a missing Direct provider")
	}
	if cfg.Inbounds[0].Listen != "172.31.208.2" {
		t.Fatal("Changing source moved listener")
	}
}

func TestRejectInvalid(t *testing.T) {
	for _, change := range []func(*Settings){
		func(a *Settings) { a.Providers[0].Interface = "ether3; bad" },
		func(a *Settings) { a.Providers[0].WAN = "192.168.88.1" },
		func(a *Settings) { a.Providers[0].ID = "wan7" },
		func(a *Settings) { a.Providers[0].Source = "172.31.208.3" },
		func(a *Settings) { a.Providers[0].ID, a.Providers[0].Source = "wan3", "172.31.208.6" },
		func(a *Settings) { a.Providers[0].Source = "172.31.208.1" },
		func(a *Settings) { a.Providers[0].Source = "172.31.208.7" },
		func(a *Settings) { a.Providers[0].Source = "192.168.88.2" },
		func(a *Settings) { a.Listeners[0].Provider = "wan6" },
		func(a *Settings) { a.Listeners[0].Port = 2081 },
	} {
		a := sample()
		change(&a)
		if _, err := compileOld(a); err == nil {
			t.Error("Invalid assignment accepted")
		}
	}
}
func TestXray(t *testing.T) {
	binary := os.Getenv("XRAY_TEST_BINARY")
	if binary == "" {
		t.Skip("Set XRAY_TEST_BINARY to run the real core")
	}
	a := sample()
	// Exercise every data list used by the default UI, including the IR list.
	a.Iran, a.Ads, a.QUIC, a.Torrent = true, true, true, true
	a.Providers[0].DNS = "192.168.10.1"
	a.Providers[2].DNS = "8.26.56.26"
	base := a.Profiles[0]
	alternate := base
	alternate.ID, alternate.Address = "other", "other.example.org"
	a.Profiles = append(a.Profiles, alternate)
	a.Listeners[2].Routes = []ListenerRoute{{Kind: "ip", Match: "203.0.113.4, 198.51.100.0/24", Target: "direct"}, {Kind: "domain", Match: "*.ir", Target: "profile:other"}}
	for _, proto := range []string{"vmess", "vless", "trojan", "shadowsocks", "http", "socks", "hysteria", "reality", "xhttp", "httpupgrade", "grpc"} {
		t.Run(proto, func(t *testing.T) {
			p := base
			p.Proto = proto
			switch proto {
			case "trojan":
				p.Secret = "example-pass"
			case "shadowsocks":
				p.Method = "chacha20-ietf-poly1305"
				p.Transport = "tcp"
				p.Security = "none"
				p.Secret = "example-pass"
			case "http", "socks":
				p.Transport = "tcp"
				p.Security = "none"
				p.Username = "test"
				p.Secret = "example-pass"
			case "hysteria":
				p.Transport = "hysteria"
				p.Secret = "example-pass"
			case "reality":
				p.Proto = "vless"
				p.Transport = "tcp"
				p.Security = "reality"
				p.PublicKey = strings.Repeat("a", 43)
				p.SNI = "example.org"
				p.ShortID = "abcd"
			case "xhttp", "httpupgrade", "grpc":
				p.Proto = "vless"
				p.Transport = proto
			}
			a.Profiles[0] = p
			b, err := compileOld(a)
			if err != nil {
				t.Fatal(err)
			}
			file := filepath.Join(t.TempDir(), "xray.json")
			if err = os.WriteFile(file, b, 0600); err != nil {
				t.Fatal(err)
			}
			if msg, err := exec.Command(binary, "run", "-test", "-config", file).CombinedOutput(); err != nil {
				t.Fatalf("%v: %s", err, msg)
			}
		})
	}
	if err := a.upgrade(); err != nil {
		t.Fatal(err)
	}
	a.Profiles[0] = base
	a.Profiles[0].Providers = []string{"wan2", "wan3"}
	for _, strategy := range []string{"random", "leastPing", "leastLoad", "activeBackup"} {
		t.Run("strategy-"+strategy, func(t *testing.T) {
			a.Profiles[0].Strategy = strategy
			a.Profiles[0].Primary = "wan2"
			a.Profiles[0].SkipFailed = strategy == "random"
			b, err := compile(a)
			if err != nil {
				t.Fatal(err)
			}
			file := filepath.Join(t.TempDir(), "xray.json")
			if err = os.WriteFile(file, b, 0600); err != nil {
				t.Fatal(err)
			}
			if msg, err := exec.Command(binary, "run", "-test", "-config", file).CombinedOutput(); err != nil {
				t.Fatalf("%v: %s", err, msg)
			}
		})
	}
}

func TestProviderRemoval(t *testing.T) {
	a := sample()
	a.Providers = a.Providers[1:]
	b, err := compileOld(a)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(b), "dns-viawan2") || strings.Contains(string(b), "-ltewan2") {
		t.Fatal("Removed provider is still in use")
	}
	if !strings.Contains(string(b), "dns-viawan4") || !strings.Contains(string(b), "dns-viawan3") {
		t.Fatal("DNS did not move to the remaining providers")
	}
	a.Providers = a.Providers[1:]
	a.Listeners[0].Provider = "wan4"
	b, err = compileOld(a)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(b), "dns-viawan3") || strings.Contains(string(b), "balancers") || !strings.Contains(string(b), "dns-viawan4") {
		t.Fatal("Single provider must handle DNS and both single and all policies")
	}
	a.Providers = nil
	if _, err := compileOld(a); err == nil {
		t.Fatal("Allowed apply without a provider")
	}
}

func TestUpgradeImplicitProviders(t *testing.T) {
	a := sample()
	a.Version = 0
	a.Providers = a.Providers[2:]
	a.Listeners[0].Provider = "7"
	a.Listeners[1].Provider = "wan4"
	a.Listeners[2].Provider = "both"
	for i := 0; i < 2; i++ {
		if err := a.upgrade(); err != nil {
			t.Fatal(err)
		}
	}
	if a.Version != settingsVersion || len(a.Providers) != 3 || a.Providers[0].ID != "9" || a.Providers[1].ID != "7" || a.Listeners[2].Policy != "policy-2082" || a.Providers[0].sourceIP(a.router()) != "172.31.208.2" || a.Providers[1].sourceIP(a.router()) != "172.31.208.3" {
		t.Fatalf("Wrong migration: %+v", a)
	}
	if _, err := compileOld(a); err != nil {
		t.Fatal(err)
	}
	a.Providers = append(a.Providers, Provider{ID: "wan2", Name: "Duplicate slot", Interface: "ether5", Gateway: "192.168.12.1", WAN: "192.168.12.2"})
	if _, err := compileOld(a); err == nil {
		t.Fatal("Accepted a duplicate source slot")
	}
	blank := Settings{Version: settingsVersion}
	if err := blank.upgrade(); err != nil || len(blank.Providers) != 0 || len(blank.Profiles) != 0 || len(blank.Listeners) != 0 {
		t.Fatal("New setups must remain empty")
	}
	older := Settings{DisabledDefaults: []string{"9"}}
	if err := older.upgrade(); err != nil || len(older.Providers) != 1 || older.Providers[0].ID != "7" {
		t.Fatal("Restored a previously removed provider")
	}
}

func TestListenerRoutingPolicy(t *testing.T) {
	a := sample()
	a.Iran, a.Ads, a.QUIC = true, true, true
	other := a.Profiles[0]
	other.ID, other.Address = "alternate", "alternate.example.org"
	a.Profiles = append(a.Profiles, other)
	a.Listeners[0].Routes = []ListenerRoute{
		{Kind: "ip", Match: "203.0.113.4, 198.51.100.19/24", Target: "direct"},
		{Kind: "domain", Match: "*.IR, exact.example.org", Target: "profile:alternate"},
	}
	a.Listeners[2].Routes = []ListenerRoute{{Kind: "domain", Match: "*.ir", Target: "profile:alternate"}}
	b, err := compileOld(a)
	if err != nil {
		t.Fatal(err)
	}
	var cfg struct {
		DNS       struct{ Servers []struct{ Domains []string } }
		Outbounds []struct{ Tag, SendThrough string }
		Routing   struct {
			Rules []struct {
				InboundTag, Domain, IP   []string
				OutboundTag, BalancerTag string
			}
			Balancers []struct {
				Tag      string
				Selector []string
			}
		}
	}
	if err := json.Unmarshal(b, &cfg); err != nil {
		t.Fatal(err)
	}
	positions := map[string]int{}
	for i, r := range cfg.Routing.Rules {
		switch {
		case r.OutboundTag == "block":
			positions["block"] = i
		case len(r.IP) == 2 && r.IP[0] == "203.0.113.4/32":
			if r.IP[1] != "198.51.100.0/24" || r.OutboundTag != "direct" || strings.Join(r.InboundTag, ",") != "lan-2080" {
				t.Fatalf("incorrect IP rule: %+v", r)
			}
			positions["ip"] = i
		case strings.Join(r.Domain, ",") == `regexp:(?i)\.ir$,full:exact.example.org`:
			if r.OutboundTag != "p-alternate-ltewan3" || strings.Join(r.InboundTag, ",") != "lan-2080" {
				t.Fatalf("incorrect domain rule: %+v", r)
			}
			positions["domain"] = i
		case r.BalancerTag == "balance-variant-3":
			if strings.Join(r.InboundTag, ",") != "lan-2082" {
				t.Fatalf("incorrect balance rule: %+v", r)
			}
			positions["alternate balance"] = i
		case strings.Join(r.Domain, ",") == "geosite:ir":
			positions["iran"] = i
		case len(r.Domain) == 0 && len(r.IP) == 0 && strings.Join(r.InboundTag, ",") == "lan-2080":
			if r.OutboundTag != "p-test-ltewan3" {
				t.Fatalf("incorrect default: %+v", r)
			}
			positions["default"] = i
		}
	}
	if len(positions) != 6 || !(positions["block"] < positions["ip"] && positions["ip"] < positions["domain"] && positions["domain"] < positions["alternate balance"] && positions["alternate balance"] < positions["iran"] && positions["iran"] < positions["default"]) {
		t.Fatalf("incorrect rule order: %v", positions)
	}
	for _, balancer := range cfg.Routing.Balancers {
		if balancer.Tag == "balance-variant-3" && strings.Join(balancer.Selector, ",") != "p-variant-3-ltewan2,p-variant-3-ltewan3,p-variant-3-ltewan4" {
			t.Fatalf("missing paths for alternate profile: %+v", balancer)
		}
	}
	if !strings.Contains(string(b), `"full:alternate.example.org"`) {
		t.Fatal("Alternate profile has no DNS resolver")
	}
}

func TestRejectInvalidListenerRoutes(t *testing.T) {
	for _, r := range []ListenerRoute{
		{Kind: "domain", Match: "https://example.org", Target: "direct"},
		{Kind: "domain", Match: "*ir", Target: "direct"},
		{Kind: "ip", Match: "192.0.2.1/33", Target: "direct"},
		{Kind: "domain", Match: "*.ir", Target: "profile:deleted"},
		{Kind: "ip", Match: " , ", Target: "direct"},
		{Kind: "anything", Match: "example.org", Target: "direct"},
	} {
		a := sample()
		a.Listeners[0].Routes = []ListenerRoute{r}
		if _, err := compileOld(a); err == nil || !strings.Contains(err.Error(), "Policy A, rule 1") {
			t.Errorf("wrong result for %+v: %v", r, err)
		}
	}
}

func TestProviderDNS(t *testing.T) {
	a := sample()
	a.Iran = true
	a.Providers[0].DNS = "192.168.10.1"
	a.Providers[2].DNS = "8.26.56.26"
	b, err := compileOld(a)
	if err != nil {
		t.Fatal(err)
	}
	var cfg struct {
		DNS struct {
			Servers []struct {
				Address, Tag string
				Domains      []string
			}
		}
		Outbounds []struct{ Tag, SendThrough string }
		Routing   struct {
			Rules []struct {
				InboundTag  []string
				OutboundTag string
			}
		}
	}
	if err := json.Unmarshal(b, &cfg); err != nil {
		t.Fatal(err)
	}
	wantSource := map[string]string{"192.168.10.1": "172.31.208.2", "9.9.9.10": "172.31.208.3", "8.26.56.26": "172.31.208.4"}
	seen := map[string]bool{}
	for _, server := range cfg.DNS.Servers {
		want, ok := wantSource[server.Address]
		if !ok {
			t.Fatalf("unexpected resolver: %+v", server)
		}
		if len(server.Domains) > 0 && server.Address != "192.168.10.1" {
			t.Fatalf("domain-specific resolver ignored primary override: %+v", server)
		}
		for _, r := range cfg.Routing.Rules {
			if len(r.InboundTag) != 1 || r.InboundTag[0] != server.Tag {
				continue
			}
			for _, o := range cfg.Outbounds {
				if o.Tag != r.OutboundTag {
					continue
				}
				if o.SendThrough != want {
					t.Fatalf("DNS for %s uses %s, want %s", server.Address, o.SendThrough, want)
				}
				seen[server.Address] = true
			}
		}
	}
	if len(seen) != len(wantSource) {
		t.Fatalf("missing DNS routes: %v", seen)
	}
	a.Providers[2].DNS = "192.168.88.1"
	if _, err := compileOld(a); err == nil {
		t.Fatal("accepted resolver in the LAN subnet")
	}
}
