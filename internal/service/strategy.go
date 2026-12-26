package service

import "fmt"

const (
	strategyRoundRobin   = "roundRobin"
	strategyRandom       = "random"
	strategyLeastPing    = "leastPing"
	strategyLeastLoad    = "leastLoad"
	strategyActiveBackup = "activeBackup"
	probeURL             = "https://www.gstatic.com/generate_204"
)

func (p Server) strategy() string {
	if p.Strategy == "" {
		return strategyRoundRobin
	}
	return p.Strategy
}

func (p Server) checkStrategy() error {
	if !oneOf(p.strategy(), strategyRoundRobin, strategyRandom, strategyLeastPing, strategyLeastLoad, strategyActiveBackup) {
		return fmt.Errorf("Choose a provider strategy for %s", p.Name)
	}
	if p.Primary != "" && !oneOf(p.Primary, p.Providers...) {
		return fmt.Errorf("Choose a default provider that %s uses", p.Name)
	}
	if p.ProbeInterval != 0 && (p.ProbeInterval < 10 || p.ProbeInterval > 120) {
		return fmt.Errorf("Use a probe interval from 10 to 120 seconds for %s", p.Name)
	}
	if p.ProbeTimeout != 0 && (p.ProbeTimeout < 1 || p.ProbeTimeout > 15) {
		return fmt.Errorf("Use a probe timeout from 1 to 15 seconds for %s", p.Name)
	}
	if p.MaxRTT != 0 && (p.MaxRTT < 100 || p.MaxRTT > 10000) {
		return fmt.Errorf("Use a maximum probe delay from 100 to 10000 ms for %s", p.Name)
	}
	if p.Tolerance != 0 && (p.Tolerance < 0.05 || p.Tolerance > 0.95) {
		return fmt.Errorf("Use an allowed probe failure rate from 0.05 to 0.95 for %s", p.Name)
	}
	return nil
}

func (p Server) probeInterval() int {
	if p.ProbeInterval > 0 {
		return p.ProbeInterval
	}
	return 10
}

func (p Server) probeTimeout() int {
	if p.ProbeTimeout > 0 {
		return p.ProbeTimeout
	}
	return 5
}

func (p Server) needsObservatory() bool {
	if len(p.Providers) < 2 {
		return false
	}
	switch p.strategy() {
	case strategyLeastPing:
		return true
	case strategyRoundRobin, strategyRandom:
		return p.SkipFailed
	default:
		return false
	}
}

func (p Server) needsBurst() bool {
	if len(p.Providers) < 2 {
		return false
	}
	return oneOf(p.strategy(), strategyLeastLoad, strategyActiveBackup)
}

func (p Server) primaryTag(tags []string) string {
	if p.Primary != "" {
		want := outboundTag(p.ID, p.Primary)
		if oneOf(want, tags...) {
			return want
		}
	}
	if len(tags) > 0 {
		return tags[0]
	}
	return ""
}

func outboundTag(profile, provider string) string {
	return "p-" + profile + "-lte" + provider
}

func profileBalancer(p Server, tags []string) M {
	balancer := M{"tag": "balance-" + p.ID, "selector": tags}
	strategy := p.strategy()
	switch strategy {
	case strategyLeastPing:
		balancer["strategy"] = M{"type": strategyLeastPing}
		balancer["fallbackTag"] = tags[0]
	case strategyLeastLoad:
		settings := M{"expected": len(tags)}
		if p.MaxRTT > 0 {
			settings["maxRTT"] = fmt.Sprintf("%dms", p.MaxRTT)
		}
		if p.Tolerance > 0 {
			settings["tolerance"] = p.Tolerance
		}
		balancer["strategy"] = M{"type": strategyLeastLoad, "settings": settings}
		balancer["fallbackTag"] = tags[0]
	case strategyActiveBackup:
		primary := p.primaryTag(tags)
		settings := M{"expected": 1, "costs": backupCosts(primary, tags)}
		if p.MaxRTT > 0 {
			settings["maxRTT"] = fmt.Sprintf("%dms", p.MaxRTT)
		}
		if p.Tolerance > 0 {
			settings["tolerance"] = p.Tolerance
		}
		balancer["strategy"] = M{"type": strategyLeastLoad, "settings": settings}
		balancer["fallbackTag"] = primary
	default:
		balancer["strategy"] = M{"type": strategy}
		if p.SkipFailed {
			balancer["fallbackTag"] = tags[0]
		}
	}
	return balancer
}

func backupCosts(primary string, tags []string) []M {
	costs := []M{}
	rank := 1
	for _, tag := range tags {
		if tag == primary {
			continue
		}
		value := 1.0
		for i := 0; i < rank; i++ {
			value *= 16
		}
		costs = append(costs, M{"match": tag, "value": value})
		rank++
	}
	return costs
}

func mergeProbe(interval, timeout, nextInterval, nextTimeout int) (int, int) {
	if interval == 0 || nextInterval < interval {
		interval = nextInterval
	}
	if timeout == 0 || nextTimeout < timeout {
		timeout = nextTimeout
	}
	return interval, timeout
}

func appendUnique(tags []string, extra ...string) []string {
	seen := map[string]bool{}
	for _, tag := range tags {
		seen[tag] = true
	}
	for _, tag := range extra {
		if !seen[tag] {
			tags = append(tags, tag)
			seen[tag] = true
		}
	}
	return tags
}
