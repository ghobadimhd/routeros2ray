package service

import (
	"strings"
	"testing"
)

func TestRouterDefaultsAndCustomSubnet(t *testing.T) {
	a := sample()
	if err := a.upgrade(); err != nil {
		t.Fatal(err)
	}
	r := a.router()
	if r.Disk != "usb1-part1" || r.EditorIP != "172.31.208.2" || r.LANAddress != "192.168.88.1" {
		t.Fatalf("defaults %+v", r)
	}
	if _, err := compile(a); err != nil {
		t.Fatal(err)
	}

	a.Router = Router{LANBridge: "lan", LANCIDR: "10.10.10.0/24", LANAddress: "10.10.10.1", AdminIP: "10.10.10.20", ContainerBridge: "br-proxy", VETH: "veth-proxy", ContainerCIDR: "10.20.30.0/29", Disk: "disk1", LayerDir: "disk1/routeros2ray-layers"}
	a.Providers[0].Source = "10.20.30.2"
	a.Providers[1].Source = "10.20.30.3"
	a.Providers[2].Source = "10.20.30.4"
	if err := a.upgrade(); err != nil {
		t.Fatal(err)
	}
	if a.Router.RootDir != "disk1/routeros2ray-root" || a.Router.EditorIP != "10.20.30.2" {
		t.Fatalf("filled %+v", a.Router)
	}
	if a.Router.LayerDir != "" {
		t.Fatal("old layer directory was kept")
	}
	data, err := compileBound(a, "10.20.30.2")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(data), `"ip": "10.10.10.1"`) || !strings.Contains(string(data), `"sendThrough": "10.20.30.2"`) {
		t.Fatalf("custom router was not used: %s", data)
	}
	a.Providers[0].WAN = "10.10.10.8"
	if _, err := compileBound(a, "10.20.30.2"); err == nil {
		t.Fatal("LAN WAN address accepted")
	}
}
