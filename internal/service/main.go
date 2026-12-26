package service

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"routeros2ray/internal/webui"
	"sync"
	"syscall"
	"time"
)

// Only the embedded page can control the supervisor. Standalone exports
// remain offline even when opened from a web server.
var page = bytes.Replace(webui.Page(), []byte("<html lang=\"en\">"), []byte("<html lang=\"en\" data-hosted>"), 1)

type process struct {
	cmd  *exec.Cmd
	done chan struct{}
}
type service struct {
	mu                        sync.Mutex
	probeMu                   sync.Mutex
	dir, addr, binary, listen string
	running                   *process
	active                    Settings
	revision                  uint64
}

func (s *service) path(name string) string { return filepath.Join(s.dir, name) }
func read(path string) ([]byte, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, 262145))
	if err != nil || len(b) > 262144 {
		return nil, errors.New("Invalid file size")
	}
	return b, nil
}
func write(path string, data []byte) error {
	f, err := os.CreateTemp(filepath.Dir(path), ".routeros2ray-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	defer f.Close()
	if _, err = f.Write(data); err != nil {
		return err
	}
	if err = f.Sync(); err != nil {
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	return os.Rename(f.Name(), path)
}
func (s *service) config(a Settings) ([]byte, error) {
	return compileBound(a, s.listen)
}
func (s *service) check(a Settings) error {
	data, err := s.config(a)
	if err != nil {
		return err
	}
	if err = write(s.path(".candidate.json"), data); err != nil {
		return fmt.Errorf("Cannot write config on USB storage")
	}
	if err := s.validateFile(s.path(".candidate.json")); err != nil {
		log.Printf("Xray validation: %s", err)
		return err
	}
	return nil
}
func (s *service) alive() bool {
	if s.running == nil {
		return false
	}
	select {
	case <-s.running.done:
		return false
	default:
		return true
	}
}
func (s *service) stop() {
	if !s.alive() {
		return
	}
	p := s.running
	p.cmd.Process.Signal(syscall.SIGTERM)
	select {
	case <-p.done:
	case <-time.After(3 * time.Second):
		p.cmd.Process.Kill()
		<-p.done
	}
}
func (s *service) start(a Settings) error {
	cmd := exec.Command(s.binary, "run", "-config", s.path(".candidate.json"))
	cmd.Stdout = io.Discard
	cmd.Stderr = io.Discard
	if err := missingXray(s.binary); err != nil {
		return err
	}
	if err := cmd.Start(); err != nil {
		return errors.New("Xray failed to launch")
	}
	p := &process{cmd: cmd, done: make(chan struct{})}
	s.running = p
	go func() { cmd.Wait(); close(p.done) }()
	deadline := time.Now().Add(8 * time.Second)
	for time.Now().Before(deadline) && s.alive() {
		ready := true
		for _, l := range a.Listeners {
			c, err := net.DialTimeout("tcp", fmt.Sprintf("%s:%d", s.listen, l.Port), 150*time.Millisecond)
			if err != nil {
				ready = false
				break
			}
			c.Close()
		}
		if ready {
			time.Sleep(150 * time.Millisecond)
			if s.alive() {
				return nil
			}
		}
		time.Sleep(90 * time.Millisecond)
	}
	s.stop()
	return errors.New("Xray did not open all listener ports")
}
func (s *service) apply(next Settings) error {
	if err := next.upgrade(); err != nil {
		return err
	}
	if err := s.check(next); err != nil {
		return err
	}
	previous := s.active
	data, _ := json.Marshal(next)
	old, _ := json.Marshal(previous)
	s.stop()
	err := s.start(next)
	if err == nil && !bytes.Equal(old, data) {
		if len(previous.Listeners) > 0 {
			err = write(s.path("routeros2ray.previous"), old)
			if err == nil {
				os.Remove(s.path("studio.previous"))
			}
		}
		if err == nil {
			err = write(s.path("routeros2ray.json"), data)
			if err == nil {
				os.Remove(s.path("studio.json"))
			}
		}
	}
	if err != nil {
		s.stop()
		if len(previous.Listeners) > 0 {
			if s.check(previous) != nil || s.start(previous) != nil {
				return errors.New("Apply failed and the previous service could not restart. Check the router")
			}
			return errors.New("Apply failed. Previous listeners restored")
		}
		return errors.New("Apply failed. Check listener ports and USB storage")
	}
	s.active = next
	s.revision++
	return nil
}
func (s *service) load() error {
	b, err := read(s.path(s.settingsFile()))
	if os.IsNotExist(err) {
		if legacy, e := read(s.path("xray-production.json")); e == nil {
			if profile, err := fromLegacy(legacy); err == nil {
				return s.apply(profile)
			}
		}
		return nil
	}
	if err != nil {
		return err
	}
	if err = json.Unmarshal(b, &s.active); err != nil {
		return err
	}
	if err = s.active.upgrade(); err != nil {
		return err
	}
	if err = s.check(s.active); err != nil {
		return err
	}
	return s.start(s.active)
}
func (s *service) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("X-Frame-Options", "DENY")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
	if r.Host != s.addr {
		http.Error(w, "Use the configured UI address", 403)
		return
	}
	if r.Method == "GET" && r.URL.Path == "/" {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Write(page)
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if r.Method == "GET" && r.URL.Path == "/status" {
		json.NewEncoder(w).Encode(M{"running": s.alive(), "revision": s.revision})
		return
	}
	if r.Method == "GET" && r.URL.Path == "/state" {
		a := s.active
		a.fillRouter()
		a.Profiles = append([]Server{}, a.Profiles...)
		for i := range a.Profiles {
			a.Profiles[i].Secret = ""
		}
		_, err := os.Stat(s.path(s.previousFile()))
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(M{"settings": a, "running": s.alive(), "backup": err == nil, "revision": s.revision})
		return
	}
	if r.Method != "POST" || !oneOf(r.URL.Path, "/apply", "/restore", "/restart", "/test", "/explain", "/speed") {
		http.NotFound(w, r)
		return
	}
	if r.Header.Get("Origin") != "http://"+s.addr || r.Header.Get("Content-Type") != "application/json" || r.Header.Get("X-RouterOS2Ray") != "1" {
		http.Error(w, "Request rejected", 403)
		return
	}
	var input struct {
		Revision    uint64   `json:"revision"`
		Settings    Settings `json:"settings"`
		Profile     string   `json:"profile"`
		Provider    string   `json:"provider"`
		Destination string   `json:"destination"`
		Port        int      `json:"port"`
	}
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 262144))
	d.DisallowUnknownFields()
	if d.Decode(&input) != nil || d.Decode(&struct{}{}) != io.EOF {
		http.Error(w, "Invalid request", 400)
		return
	}
	if input.Revision != s.revision {
		http.Error(w, "Settings changed in another tab. Reload before applying.", 409)
		return
	}
	a := input.Settings
	switch r.URL.Path {
	case "/restore":
		b, err := read(s.path(s.previousFile()))
		if err != nil || json.Unmarshal(b, &a) != nil {
			http.Error(w, "No backup available", 409)
			return
		}
	case "/restart":
		a = s.active
	case "/apply", "/test", "/explain", "/speed":
		for i, p := range a.Profiles {
			if p.Secret != "" {
				continue
			}
			for _, old := range s.active.Profiles {
				if old.ID == p.ID && old.Address == p.Address && old.Proto == p.Proto && old.Port == p.Port && old.SNI == p.SNI && old.Host == p.Host && old.Path == p.Path && old.Transport == p.Transport && old.Security == p.Security {
					a.Profiles[i].Secret = old.Secret
				}
			}
		}
	}
	if r.URL.Path == "/test" || r.URL.Path == "/explain" || r.URL.Path == "/speed" {
		if input.Profile != "" && input.Provider != "" || r.URL.Path == "/speed" && input.Profile == "" && input.Provider == "" {
			http.Error(w, "Choose a profile or a provider", 400)
			return
		}
		if !s.probeMu.TryLock() {
			http.Error(w, "A test is already running", 409)
			return
		}
		defer s.probeMu.Unlock()
		s.mu.Unlock()
		defer s.mu.Lock()
		var results any
		var err error
		switch r.URL.Path {
		case "/explain":
			results, err = s.explain(r.Context(), a, input.Port, input.Destination)
		case "/speed":
			if input.Provider != "" {
				results, err = s.speedProvider(r.Context(), a, input.Provider)
			} else {
				results, err = s.speedProfile(r.Context(), a, input.Profile)
			}
		default:
			results, err = s.testProfile(r.Context(), a, input.Profile)
		}
		if err != nil {
			http.Error(w, err.Error(), 422)
			return
		}
		json.NewEncoder(w).Encode(results)
		return
	}
	if err := s.apply(a); err != nil {
		http.Error(w, err.Error(), 422)
		return
	}
	w.WriteHeader(204)
}
func env(name, legacy, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	if v := os.Getenv(legacy); v != "" {
		return v
	}
	return fallback
}
func (s *service) settingsFile() string {
	if _, err := os.Stat(s.path("routeros2ray.json")); err == nil {
		return "routeros2ray.json"
	}
	if _, err := os.Stat(s.path("studio.json")); err == nil {
		return "studio.json"
	}
	return "routeros2ray.json"
}
func (s *service) previousFile() string {
	if _, err := os.Stat(s.path("routeros2ray.previous")); err == nil {
		return "routeros2ray.previous"
	}
	if _, err := os.Stat(s.path("studio.previous")); err == nil {
		return "studio.previous"
	}
	return "routeros2ray.previous"
}
func Serve() {
	defaults := defaultRouter()
	s := &service{addr: env("ROUTEROS2RAY_LISTEN", "DLX_LISTEN", defaults.EditorIP+":8090"), dir: env("ROUTEROS2RAY_DIR", "DLX_DIR", "/config"), binary: env("ROUTEROS2RAY_XRAY", "DLX_XRAY", "/xray"), listen: env("ROUTEROS2RAY_BIND", "DLX_BIND", containerIP), revision: uint64(time.Now().UnixMilli()), active: Settings{Version: settingsVersion, Iran: true, Ads: true, QUIC: true, Torrent: true, Router: defaults}}
	s.checkSavedCandidate()
	if err := s.load(); err != nil {
		log.Print("Xray startup failed: ", err)
	}
	server := http.Server{Addr: s.addr, Handler: s, ReadHeaderTimeout: 4 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 180 * time.Second, IdleTimeout: 15 * time.Second, MaxHeaderBytes: 8192}
	ctx, quit := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer quit()
	go func() { <-ctx.Done(); server.Close() }()
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Print(err)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.stop()
}
