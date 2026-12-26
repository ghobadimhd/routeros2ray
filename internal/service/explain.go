package service

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/netip"
	"os/exec"
	"strings"
	"time"
)

// Run the selected listener's real routing rules with tagged blackholes in
// place of traffic outbounds. Only DNS lookups can leave the test process.
func (s *service) explain(ctx context.Context, a Settings, port int, host string) (M, error) {
	host = strings.ToLower(strings.TrimSpace(host))
	if ip, err := netip.ParseAddr(host); err != nil && !hostname(host) || err == nil && !ip.Is4() {
		return nil, fmt.Errorf("Enter a domain or IPv4 address")
	}
	var listener Listener
	for _, l := range a.Listeners {
		if l.Port == port {
			listener = l
			break
		}
	}
	if listener.Port == 0 {
		return nil, fmt.Errorf("Select a listener")
	}
	a.Listeners = []Listener{listener}
	config, err := buildConfig(a, s.listen)
	if err != nil {
		return nil, err
	}
	var policy Policy
	for _, p := range a.Policies {
		if p.ID == listener.Policy {
			policy = p
			break
		}
	}
	socket, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, fmt.Errorf("Cannot reserve a local port")
	}
	addr := socket.Addr().String()
	defer socket.Close()
	config["inbounds"] = []M{{"listen": "127.0.0.1", "port": socket.Addr().(*net.TCPAddr).Port, "tag": fmt.Sprintf("lan-%d", port), "protocol": "http"}}
	config["log"] = M{"loglevel": "info"}
	delete(config, "observatory")
	delete(config, "burstObservatory")
	routing := config["routing"].(M)
	delete(routing, "balancers")
	var out []M
	for _, o := range config["outbounds"].([]M) {
		if strings.HasPrefix(o["tag"].(string), "dns-egress") {
			out = append(out, o)
		}
	}
	decisions := map[string]M{}
	custom := 0
	for _, r := range routing["rules"].([]M) {
		tag, _ := r["outboundTag"].(string)
		if strings.HasPrefix(tag, "dns-egress") {
			continue
		}
		decision := M{"profile": policy.Profile, "rule": "Default profile"}
		if tag == "block" {
			decision = M{"rule": "Shared block", "blocked": true}
		}
		if tag == "direct" {
			decision = M{"rule": "Shared Direct rule", "direct": true}
		}
		if r["inboundTag"] != nil && custom < len(policy.Routes) {
			route := policy.Routes[custom]
			custom++
			decision["rule"] = fmt.Sprintf("Rule %d", custom)
			if route.Target != "direct" {
				decision["profile"] = strings.TrimPrefix(route.Target, "profile:")
			}
		}
		marker := fmt.Sprintf("decision-%d", len(decisions))
		decisions[marker] = decision
		delete(r, "balancerTag")
		r["outboundTag"] = marker
		out = append(out, M{"tag": marker, "protocol": "blackhole"})
	}
	config["outbounds"] = out
	data, err := json.Marshal(config)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, 9*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, s.binary, "run", "-c", "stdin:", "-format", "json")
	cmd.Stdin = bytes.NewReader(data)
	pipe, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	socket.Close()
	if err = startDiagnostic(cmd, []string{addr}); err != nil {
		return nil, err
	}
	defer stopDiagnostic(cmd)
	c, err := net.DialTimeout("tcp", addr, time.Second)
	if err != nil {
		return nil, err
	}
	defer c.Close()
	if _, err = fmt.Fprintf(c, "CONNECT %s:443 HTTP/1.1\r\nHost: %s:443\r\n\r\n", host, host); err != nil {
		return nil, err
	}
	scan := bufio.NewScanner(pipe)
	for scan.Scan() {
		_, tail, ok := strings.Cut(scan.Text(), " -> decision-")
		if !ok {
			continue
		}
		marker, _, _ := strings.Cut(tail, "]")
		if result := decisions["decision-"+marker]; result != nil {
			return result, nil
		}
	}
	return nil, fmt.Errorf("No routing decision received. Check DNS and geo data.")
}
