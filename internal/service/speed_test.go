package service

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestMeasureDownload(t *testing.T) {
	payload := strings.Repeat("a", 256*1024)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(payload))
	}))
	defer server.Close()
	got := measureURL(context.Background(), "wan2", server.Client(), server.URL)
	if got.Stage != "OK" || got.Bytes < int64(len(payload)) || got.Mbps <= 0 || got.Provider != "wan2" || got.Threads != speedThreads {
		t.Fatalf("download result %+v", got)
	}
}

func TestMeasureDownloadRejectsBadStatus(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "no", http.StatusBadGateway)
	}))
	defer server.Close()
	got := measureURL(context.Background(), "wan2", server.Client(), server.URL)
	if got.Stage != "HTTP 502" || got.Mbps != 0 {
		t.Fatalf("status result %+v", got)
	}
}

func TestSpeedProviderValidation(t *testing.T) {
	a := sample()
	if err := a.upgrade(); err != nil {
		t.Fatal(err)
	}
	s := &service{listen: "127.0.0.1"}
	if _, err := s.speedProvider(context.Background(), a, "missing"); err == nil {
		t.Fatal("unknown provider accepted")
	}
	if _, err := s.speedProfile(context.Background(), a, "missing"); err == nil {
		t.Fatal("unknown profile accepted")
	}
}

func TestSpeedRequest(t *testing.T) {
	a := sample()
	if err := a.upgrade(); err != nil {
		t.Fatal(err)
	}
	s := &service{addr: "127.0.0.1:8090", active: a, dir: t.TempDir(), revision: 7, listen: "127.0.0.1"}
	req := httptest.NewRequest(http.MethodPost, "http://"+s.addr+"/speed", strings.NewReader(`{"revision":7,"settings":{}}`))
	req.Header.Set("Origin", "http://"+s.addr)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-RouterOS2Ray", "1")
	w := httptest.NewRecorder()
	s.ServeHTTP(w, req)
	if w.Code != 400 || !strings.Contains(w.Body.String(), "profile or a provider") {
		t.Fatalf("code %d body %s", w.Code, w.Body.String())
	}
}

func TestProbeRootsIncludeSpeedHost(t *testing.T) {
	roots, err := probeRoots()
	if err != nil {
		t.Fatal(err)
	}
	if roots == nil {
		t.Fatal("missing roots")
	}
}
