package service

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestMissingXrayBinary(t *testing.T) {
	s := &service{binary: filepathMissing(t), dir: t.TempDir()}
	err := s.validateFile(s.path("xray.json"))
	if err == nil || !strings.Contains(err.Error(), "missing") {
		t.Fatalf("Expected a missing Xray error, got %v", err)
	}
}

func filepathMissing(t *testing.T) string {
	t.Helper()
	return t.TempDir() + "/xray"
}

func TestStateAndStatus(t *testing.T) {
	a := sample()
	if err := a.upgrade(); err != nil {
		t.Fatal(err)
	}
	s := &service{addr: "127.0.0.1:8090", active: a, dir: t.TempDir(), revision: 123}
	done := make(chan struct{})
	s.running = &process{done: done}
	get := func(path string) M {
		t.Helper()
		w := httptest.NewRecorder()
		s.ServeHTTP(w, httptest.NewRequest("GET", "http://"+s.addr+path, nil))
		if w.Code != 200 || strings.Contains(w.Body.String(), a.Profiles[0].Secret) {
			t.Fatalf("Invalid or unredacted %s", path)
		}
		var result M
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
			t.Fatal(err)
		}
		return result
	}
	state := get("/state")
	if state["running"] != true || state["settings"].(map[string]any)["version"] != float64(settingsVersion) {
		t.Fatal("Expected running service and migrated state")
	}
	if s.active.Profiles[0].Secret == "" {
		t.Fatal("Reading state cleared the stored credential")
	}
	close(done)
	status := get("/status")
	if status["running"] != false || status["revision"] != float64(s.revision) || status["settings"] != nil {
		t.Fatal("Status must reflect a stopped process without sending settings")
	}
}

func TestXrayRouteExplanation(t *testing.T) {
	binary := os.Getenv("XRAY_TEST_BINARY")
	if binary == "" || os.Getenv("ROUTEROS2RAY_LOOPBACK_TEST") != "1" {
		t.Skip("Set XRAY_TEST_BINARY and ROUTEROS2RAY_LOOPBACK_TEST=1 for loopback diagnostics")
	}
	a := sample()
	a.Listeners[0].Routes = []ListenerRoute{
		{Kind: "domain", Match: "*.example.org", Target: "direct"},
		{Kind: "ip", Match: "192.0.2.0/24", Target: "profile:test"},
	}
	if err := a.upgrade(); err != nil {
		t.Fatal(err)
	}
	s := &service{binary: binary, listen: "127.0.0.1"}
	for _, tc := range []struct{ host, rule, profile string }{
		{"www.example.org", "Rule 1", ""},
		{"192.0.2.1", "Rule 2", "test"},
		{"192.168.3.1", "Shared Direct rule", ""},
		{"1.1.1.1", "Default profile", "test"},
	} {
		got, err := s.explain(context.Background(), a, 2080, tc.host)
		if err != nil {
			t.Fatal(err)
		}
		profile, _ := got["profile"].(string)
		if got["rule"] != tc.rule || profile != tc.profile {
			t.Errorf("%s matched %+v", tc.host, got)
		}
	}
	if s.running != nil {
		t.Fatal("Explanation started a production process")
	}
}
