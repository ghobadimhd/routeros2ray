package studio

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

func validAddress(value string) bool {
	ip, err := netip.ParseAddr(value)
	return err == nil && ip.Is4() && ip.IsGlobalUnicast() && !netip.MustParsePrefix("172.31.208.0/29").Contains(ip) && !netip.MustParsePrefix("192.168.88.0/24").Contains(ip)
}

// Older settings derive the source from the provider ID. The ID still names
// the routing table and listener references when the source changes.
var defaultSources = map[string]string{
	"wan2": "172.31.208.2", "wan3": "172.31.208.3", "wan4": "172.31.208.4",
	"wan5": "172.31.208.5", "wan6": "172.31.208.6", "7": "172.31.208.3", "9": "172.31.208.2",
}

func (p Provider) sourceIP() string {
	if p.Source != "" {
		return p.Source
	}
	return defaultSources[p.ID]
}

func providerIDs(providers []Provider) ([]string, error) {
	ids := make([]string, 0, len(providers))
	seenIDs := map[string]bool{}
	sources, gateways, wanIPs := map[string]bool{}, map[string]bool{}, map[string]bool{}
	for _, p := range providers {
		src := p.sourceIP()
		if !oneOf(src, "172.31.208.2", "172.31.208.3", "172.31.208.4", "172.31.208.5", "172.31.208.6") || sources[src] {
			return nil, fmt.Errorf("Choose a unique container source from 172.31.208.2 to 172.31.208.6 for %q", p.Name)
		}
		if defaultSources[p.ID] == "" || seenIDs[p.ID] || !label(p.Name) || !ifaceName.MatchString(p.Interface) || oneOf(p.Interface, "bridge", "br-dlx", "veth-dlx", "lo") || !validAddress(p.Gateway) || !validAddress(p.WAN) || p.Gateway == p.WAN || gateways[p.Gateway] || wanIPs[p.WAN] {
			return nil, fmt.Errorf("Check provider %q, its interface, gateway and WAN address", p.Name)
		}
		if p.DNS != "" && !validAddress(p.DNS) {
			return nil, fmt.Errorf("Provider %q: use a valid DNS IPv4 address outside the LAN and container subnets", p.Name)
		}
		seenIDs[p.ID] = true
		sources[src], gateways[p.Gateway], wanIPs[p.WAN] = true, true, true
		ids = append(ids, p.ID)
	}
	return ids, nil
}
