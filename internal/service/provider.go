package service

import (
	"fmt"
	"net/netip"
	"regexp"
)

type Provider struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Interface string `json:"interface"`
	Gateway   string `json:"gateway"`
	WAN       string `json:"wan"`
	Source    string `json:"source,omitempty"`
	DNS       string `json:"dns,omitempty"`
}

var ifaceName = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,30}$`)

func validAddress(value string, r Router) bool {
	ip, err := netip.ParseAddr(value)
	return err == nil && ip.Is4() && ip.IsGlobalUnicast() && !inPrefix(value, r.ContainerCIDR) && !inPrefix(value, r.LANCIDR)
}

func (p Provider) sourceIP(r Router) string {
	if p.Source != "" {
		return p.Source
	}
	return r.defaultSource(p.ID)
}

func (s Settings) directProvider() (Provider, error) {
	if len(s.Providers) == 0 {
		return Provider{}, fmt.Errorf("Add at least one provider")
	}
	if s.DirectProvider == "" {
		return s.Providers[0], nil
	}
	for _, p := range s.Providers {
		if p.ID == s.DirectProvider {
			return p, nil
		}
	}
	return Provider{}, fmt.Errorf("Choose a provider for Direct traffic")
}

func (s Settings) providerIDs() ([]string, error) {
	r := s.router()
	if err := r.valid(); err != nil {
		return nil, err
	}
	ids := make([]string, 0, len(s.Providers))
	seenIDs := map[string]bool{}
	sources, gateways, wanIPs := map[string]bool{}, map[string]bool{}, map[string]bool{}
	allowed := r.sources()
	for _, p := range s.Providers {
		src := p.sourceIP(r)
		if !contains(allowed, src) || sources[src] {
			return nil, fmt.Errorf("Choose a unique container source from the deployed subnet for %q", p.Name)
		}
		if !oneOf(p.ID, "wan2", "wan3", "wan4", "wan5", "wan6", "7", "9") || seenIDs[p.ID] || !label(p.Name) || !ifaceName.MatchString(p.Interface) || oneOf(p.Interface, r.LANBridge, r.ContainerBridge, r.VETH, "lo") || !validAddress(p.Gateway, r) || !validAddress(p.WAN, r) || p.Gateway == p.WAN || gateways[p.Gateway] || wanIPs[p.WAN] {
			return nil, fmt.Errorf("Check provider %q, its interface, gateway and WAN address", p.Name)
		}
		if p.DNS != "" && !validAddress(p.DNS, r) {
			return nil, fmt.Errorf("Provider %q: use a valid DNS IPv4 address outside the LAN and container subnets", p.Name)
		}
		seenIDs[p.ID] = true
		sources[src], gateways[p.Gateway], wanIPs[p.WAN] = true, true, true
		ids = append(ids, p.ID)
	}
	return ids, nil
}
