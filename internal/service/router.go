package service

import (
	"fmt"
	"net/netip"
	"regexp"
	"strconv"
	"strings"
)

// Router is the deployed network and disk layout. Empty fields use the
// current home defaults so older settings keep working.
type Router struct {
	LANBridge        string `json:"lanBridge,omitempty"`
	LANCIDR          string `json:"lanCIDR,omitempty"`
	LANAddress       string `json:"lanAddress,omitempty"`
	AdminIP          string `json:"adminIP,omitempty"`
	ContainerBridge  string `json:"containerBridge,omitempty"`
	VETH             string `json:"veth,omitempty"`
	ContainerCIDR    string `json:"containerCIDR,omitempty"`
	ContainerGateway string `json:"containerGateway,omitempty"`
	EditorIP         string `json:"editorIP,omitempty"`
	Disk             string `json:"disk,omitempty"`
	RootDir          string `json:"rootDir,omitempty"`
	LayerDir         string `json:"layerDir,omitempty"` // Used by 4.0.7 and earlier. Accepted, then dropped.
	ConfigDir        string `json:"configDir,omitempty"`
	Image            string `json:"image,omitempty"`
	Container        string `json:"container,omitempty"`
	MountList        string `json:"mountList,omitempty"`
	Memory           int    `json:"memory,omitempty"`
	UIPort           int    `json:"uiPort,omitempty"`
	ListenFrom       int    `json:"listenFrom,omitempty"`
	ListenTo         int    `json:"listenTo,omitempty"`
}

var diskPath = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_./-]{0,120}$`)
var rosName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.-]{0,30}$`)

func defaultRouter() Router {
	return Router{
		LANBridge:        "bridge",
		LANCIDR:          "192.168.88.0/24",
		LANAddress:       "192.168.88.1",
		AdminIP:          "192.168.88.102",
		ContainerBridge:  "br-routeros2ray",
		VETH:             "veth-routeros2ray",
		ContainerCIDR:    "172.31.208.0/29",
		ContainerGateway: "172.31.208.1",
		EditorIP:         "172.31.208.2",
		Disk:             "usb1-part1",
		RootDir:          "usb1-part1/routeros2ray-root",
		ConfigDir:        "usb1-part1/routeros2ray-config",
		Image:            "usb1-part1/routeros2ray.tar",
		Container:        "routeros2ray",
		MountList:        "ROUTEROS2RAY",
		Memory:           268435456,
		UIPort:           8090,
		ListenFrom:       2080,
		ListenTo:         2095,
	}
}

func (r Router) filled() Router {
	d := defaultRouter()
	if r.LANBridge == "" {
		r.LANBridge = d.LANBridge
	}
	if r.LANCIDR == "" {
		r.LANCIDR = d.LANCIDR
	}
	if r.LANAddress == "" {
		r.LANAddress = d.LANAddress
	}
	if r.AdminIP == "" {
		r.AdminIP = d.AdminIP
	}
	if r.ContainerBridge == "" {
		r.ContainerBridge = d.ContainerBridge
	}
	if r.VETH == "" {
		r.VETH = d.VETH
	}
	if r.ContainerCIDR == "" {
		r.ContainerCIDR = d.ContainerCIDR
	}
	if r.ContainerGateway == "" {
		r.ContainerGateway = firstHost(r.ContainerCIDR, d.ContainerGateway)
	}
	if r.EditorIP == "" {
		r.EditorIP = secondHost(r.ContainerCIDR, d.EditorIP)
	}
	if r.Disk == "" {
		r.Disk = d.Disk
	}
	if r.RootDir == "" {
		r.RootDir = r.Disk + "/routeros2ray-root"
	}
	r.LayerDir = ""
	if r.ConfigDir == "" {
		r.ConfigDir = r.Disk + "/routeros2ray-config"
	}
	if r.Image == "" {
		r.Image = r.Disk + "/routeros2ray.tar"
	}
	if r.Container == "" {
		r.Container = d.Container
	}
	if r.MountList == "" {
		r.MountList = d.MountList
	}
	if r.Memory == 0 {
		r.Memory = d.Memory
	}
	if r.UIPort == 0 {
		r.UIPort = d.UIPort
	}
	if r.ListenFrom == 0 {
		r.ListenFrom = d.ListenFrom
	}
	if r.ListenTo == 0 {
		r.ListenTo = d.ListenTo
	}
	return r
}

func (s Settings) router() Router {
	return s.Router.filled()
}

func (s *Settings) fillRouter() {
	s.Router = s.Router.filled()
}

func parsePrefix(value string) (netip.Prefix, error) {
	prefix, err := netip.ParsePrefix(value)
	if err != nil || !prefix.Addr().Is4() || prefix.Bits() < 24 || prefix.Bits() > 30 {
		return netip.Prefix{}, fmt.Errorf("use an IPv4 subnet from /24 to /30")
	}
	return prefix.Masked(), nil
}

func hostIPs(cidr string) []string {
	prefix, err := parsePrefix(cidr)
	if err != nil {
		return nil
	}
	var hosts []string
	addr := prefix.Addr()
	for prefix.Contains(addr) {
		next := addr.Next()
		if addr != prefix.Addr() && prefix.Contains(next) {
			hosts = append(hosts, addr.String())
		}
		if !next.IsValid() {
			break
		}
		addr = next
	}
	return hosts
}

func firstHost(cidr, fallback string) string {
	hosts := hostIPs(cidr)
	if len(hosts) == 0 {
		return fallback
	}
	return hosts[0]
}

func secondHost(cidr, fallback string) string {
	hosts := hostIPs(cidr)
	if len(hosts) < 2 {
		return fallback
	}
	return hosts[1]
}

func (r Router) prefixLen() int {
	prefix, err := parsePrefix(r.ContainerCIDR)
	if err != nil {
		return 29
	}
	return prefix.Bits()
}

func (r Router) sources() []string {
	gateway, _ := netip.ParseAddr(r.ContainerGateway)
	var out []string
	for _, ip := range hostIPs(r.ContainerCIDR) {
		if ip != gateway.String() {
			out = append(out, ip)
		}
	}
	return out
}

func (r Router) defaultSource(id string) string {
	sources := r.sources()
	index := map[string]int{"9": 0, "wan2": 0, "7": 1, "wan3": 1, "wan4": 2, "wan5": 3, "wan6": 4}[id]
	if index >= 0 && index < len(sources) {
		return sources[index]
	}
	if len(sources) > 0 {
		return sources[0]
	}
	return ""
}

func inPrefix(value, cidr string) bool {
	ip, err := netip.ParseAddr(value)
	prefix, perr := parsePrefix(cidr)
	return err == nil && perr == nil && prefix.Contains(ip)
}

func usableHost(value, cidr string) bool {
	ip, err := netip.ParseAddr(value)
	if err != nil || !ip.Is4() {
		return false
	}
	for _, host := range hostIPs(cidr) {
		if host == ip.String() {
			return true
		}
	}
	return false
}

func (r Router) valid() error {
	r = r.filled()
	if !rosName.MatchString(r.LANBridge) || !rosName.MatchString(r.ContainerBridge) || !rosName.MatchString(r.VETH) || !rosName.MatchString(r.Container) || !rosName.MatchString(r.MountList) {
		return fmt.Errorf("Check the bridge, VETH, container and mount names")
	}
	if r.LANBridge == r.ContainerBridge || r.LANBridge == r.VETH || r.ContainerBridge == r.VETH {
		return fmt.Errorf("LAN bridge, container bridge and VETH must use different names")
	}
	if _, err := parsePrefix(r.LANCIDR); err != nil {
		return fmt.Errorf("Check the LAN subnet")
	}
	if _, err := parsePrefix(r.ContainerCIDR); err != nil {
		return fmt.Errorf("Check the container subnet")
	}
	if r.LANCIDR == r.ContainerCIDR || prefixesOverlap(r.LANCIDR, r.ContainerCIDR) {
		return fmt.Errorf("LAN and container subnets must not overlap")
	}
	if !usableHost(r.LANAddress, r.LANCIDR) || !usableHost(r.AdminIP, r.LANCIDR) {
		return fmt.Errorf("LAN address and admin IP must be usable addresses in the LAN subnet")
	}
	if !usableHost(r.ContainerGateway, r.ContainerCIDR) || !usableHost(r.EditorIP, r.ContainerCIDR) || r.ContainerGateway == r.EditorIP {
		return fmt.Errorf("Container gateway and editor IP must be different usable addresses in the container subnet")
	}
	sources := r.sources()
	if len(sources) < 1 || !contains(sources, r.EditorIP) {
		return fmt.Errorf("Keep the editor IP on the container subnet, not on the gateway")
	}
	for _, path := range []string{r.Disk, r.RootDir, r.ConfigDir, r.Image} {
		if !diskPath.MatchString(path) || strings.Contains(path, "..") {
			return fmt.Errorf("Check the disk and directory paths")
		}
	}
	if r.Memory < 64<<20 || r.Memory > 1<<30 || r.UIPort < 1 || r.UIPort > 65535 || r.ListenFrom < 1 || r.ListenTo > 65535 || r.ListenFrom > r.ListenTo {
		return fmt.Errorf("Check memory, UI port and listener port range")
	}
	return nil
}

func prefixesOverlap(a, b string) bool {
	left, err1 := parsePrefix(a)
	right, err2 := parsePrefix(b)
	if err1 != nil || err2 != nil {
		return true
	}
	return left.Contains(right.Addr()) || right.Contains(left.Addr())
}

func contains(list []string, value string) bool {
	for _, item := range list {
		if item == value {
			return true
		}
	}
	return false
}

func (r Router) vethAddress(ips ...string) string {
	bits := strconv.Itoa(r.prefixLen())
	seen := map[string]bool{}
	var out []string
	for _, ip := range ips {
		if ip == "" || seen[ip] {
			continue
		}
		seen[ip] = true
		out = append(out, ip+"/"+bits)
	}
	return strings.Join(out, ",")
}
