package service

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
)

func fromLegacy(data []byte) (Settings, error) {
	var saved struct {
		Outbounds []struct {
			Tag      string
			Settings struct {
				Vnext []struct {
					Address string
					Port    int
					Users   []struct{ ID string }
				}
			}
			StreamSettings struct {
				TLSSettings struct{ ServerName string }
				WSSettings  struct{ Host, Path string }
			}
		}
		Routing struct {
			Rules []struct {
				Domain, IP, Protocol, InboundTag        []string
				Network, Port, OutboundTag, BalancerTag string
			}
		}
	}
	var p Server
	var a struct {
		Settings
		Mode string
	}
	if err := json.Unmarshal(data, &saved); err != nil {
		return a.Settings, err
	}
	for _, o := range saved.Outbounds {
		if o.Tag != "vmess-lte9" {
			continue
		}
		if len(o.Settings.Vnext) != 1 || len(o.Settings.Vnext[0].Users) != 1 {
			break
		}
		s := o.Settings.Vnext[0]
		p.Address, p.Port, p.Secret = s.Address, s.Port, s.Users[0].ID
		p.SNI = o.StreamSettings.TLSSettings.ServerName
		p.Host, p.Path = o.StreamSettings.WSSettings.Host, o.StreamSettings.WSSettings.Path
	}
	for _, r := range saved.Routing.Rules {
		if slices.Contains(r.InboundTag, "lan-socks") {
			switch r.OutboundTag {
			case "vmess-lte7":
				a.Mode = "7"
			case "vmess-lte9":
				a.Mode = "9"
			case "":
				if r.BalancerTag == "dual-lte" {
					a.Mode = "both"
				}
			}
		}
		if slices.Contains(r.Domain, "geosite:ir") {
			a.Iran = true
		}
		if slices.Contains(r.Domain, "geosite:category-ads-all") {
			a.Ads = true
		}
		if r.Network == "udp" && r.Port == "443" && r.OutboundTag == "block" {
			a.QUIC = true
		}
		if slices.Contains(r.Protocol, "bittorrent") && r.OutboundTag == "direct" {
			a.Torrent = true
		}
	}
	p.ID = "legacy"
	p.Name = "Home VMess"
	p.Proto = "vmess"
	p.Transport = "ws"
	p.Security = "tls"
	if !p.valid() {
		return Settings{}, errors.New("unsupported config")
	}
	a.Profiles = []Server{p}
	a.Listeners = []Listener{{Name: "Home", Port: 2080, Protocol: "socks", Provider: a.Mode, Profile: p.ID}}
	return a.Settings, nil
}

const settingsVersion = 5

// Old settings stored only extra providers. Materialize the implicit records
// once, keeping their IDs and putting the former direct/DNS path first.
func (s *Settings) upgrade() error {
	if s.Version == settingsVersion {
		s.fillRouter()
		return s.Router.valid()
	}
	if s.Version == 3 || s.Version == 4 {
		return s.upgradePolicies()
	}
	if s.Version != 0 {
		return errors.New("unsupported settings version")
	}
	old := []Provider{
		{ID: "9", Name: "LTE 9", Interface: "ether4", Gateway: "192.168.9.1", WAN: "192.168.9.2"},
		{ID: "7", Name: "LTE 7", Interface: "ether2", Gateway: "192.168.7.1", WAN: "192.168.7.2"},
	}
	var providers []Provider
	for _, p := range old {
		if !slices.Contains(s.DisabledDefaults, p.ID) {
			providers = append(providers, p)
		}
	}
	s.Providers = append(providers, s.Providers...)
	for i := range s.Listeners {
		if s.Listeners[i].Provider == "both" {
			s.Listeners[i].Provider = "all"
		}
	}
	s.DisabledDefaults = nil
	return s.upgradePolicies()
}

// A legacy profile can be shared by listeners with different WAN choices.
// Keep its first binding and reuse one copy for each additional binding.
func (s *Settings) upgradePolicies() error {
	original := map[string]Server{}
	used := map[string]bool{}
	for _, p := range s.Profiles {
		original[p.ID] = p
		used[p.ID] = true
	}
	var all []string
	for _, p := range s.Providers {
		all = append(all, p.ID)
	}
	bindings := map[string]string{}
	assigned := map[string]bool{}
	bind := func(id, provider string) string {
		key := id + ":" + provider
		if existing := bindings[key]; existing != "" {
			return existing
		}
		p, ok := original[id]
		if !ok {
			return id
		}
		p.Providers = []string{provider}
		if provider == "all" {
			p.Providers = all
		}
		if assigned[id] {
			for i := 1; ; i++ {
				p.ID = fmt.Sprintf("variant-%d", i)
				if !used[p.ID] {
					break
				}
			}
			used[p.ID] = true
			p.Name = fmt.Sprintf("%.110s · %s", p.Name, provider)
			s.Profiles = append(s.Profiles, p)
		} else {
			for i := range s.Profiles {
				if s.Profiles[i].ID == id {
					s.Profiles[i] = p
					break
				}
			}
		}
		assigned[id] = true
		bindings[key] = p.ID
		return p.ID
	}
	for i, l := range s.Listeners {
		policy := Policy{ID: fmt.Sprintf("policy-%d", l.Port), Name: l.Name, Profile: bind(l.Profile, l.Provider), Routes: slices.Clone(l.Routes)}
		for j, r := range policy.Routes {
			if id, ok := strings.CutPrefix(r.Target, "profile:"); ok {
				policy.Routes[j].Target = "profile:" + bind(id, l.Provider)
			}
		}
		s.Policies = append(s.Policies, policy)
		s.Listeners[i] = Listener{Name: l.Name, Port: l.Port, Protocol: l.Protocol, Policy: policy.ID}
	}
	for i, p := range s.Profiles {
		if len(p.Providers) == 0 {
			s.Profiles[i].Providers = all
		}
	}
	s.Version = settingsVersion
	s.fillRouter()
	return s.Router.valid()
}
