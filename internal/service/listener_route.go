package service

import (
	"errors"
	"net/netip"
	"regexp"
	"strings"
)

const maxListenerRoutes = 12

type ListenerRoute struct {
	Kind   string `json:"kind"`
	Match  string `json:"match"`
	Target string `json:"target"`
}

func (r ListenerRoute) matches() ([]string, error) {
	terms := strings.FieldsFunc(r.Match, func(c rune) bool { return c == ',' || c == ' ' || c == '\t' || c == '\n' || c == '\r' })
	if len(r.Match) > 512 || len(terms) == 0 || len(terms) > 16 {
		return nil, errors.New("enter 1–16 comma-separated values, up to 512 characters")
	}
	matches := make([]string, 0, len(terms))
	for _, term := range terms {
		switch r.Kind {
		case "domain":
			host, wildcard := strings.CutPrefix(strings.ToLower(term), "*.")
			if !hostname(host) {
				return nil, errors.New("use a domain like example.org or a wildcard like *.ir")
			}
			if wildcard {
				matches = append(matches, "regexp:(?i)\\."+regexp.QuoteMeta(host)+"$")
			} else {
				matches = append(matches, "full:"+host)
			}
		case "ip":
			if ip, err := netip.ParseAddr(term); err == nil && ip.Is4() {
				matches = append(matches, ip.String()+"/32")
			} else if prefix, err := netip.ParsePrefix(term); err == nil && prefix.Addr().Is4() {
				matches = append(matches, prefix.Masked().String())
			} else {
				return nil, errors.New("use an IPv4 address or range, like 203.0.113.4 or 198.51.100.0/24")
			}
		default:
			return nil, errors.New("choose Domain or IPv4 address/range")
		}
	}
	return matches, nil
}
