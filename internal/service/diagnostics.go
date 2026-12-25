package service

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

// Keep only the tail of the process output, never expose arbitrary Xray text
// (which may contain server credentials) through HTTP or RouterOS logs.
type diagnosticTail struct{ data []byte }

func (t *diagnosticTail) Write(p []byte) (int, error) {
	const limit = 16384
	t.data = append(t.data, p...)
	if len(t.data) > limit {
		t.data = t.data[len(t.data)-limit:]
	}
	return len(p), nil
}
func xrayFailure(err error, output []byte) error {
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		return errors.New("Xray validation timed out after 12 seconds")
	case errors.Is(err, syscall.ENOENT):
		return errors.New("Xray executable is missing. Extract the container image again if the layer directory disappeared")
	case errors.Is(err, syscall.EACCES), errors.Is(err, syscall.EPERM):
		return errors.New("RouterOS denied execution of Xray")
	case errors.Is(err, syscall.ENOEXEC):
		return errors.New("Xray executable format or architecture is incompatible")
	}
	var exit *exec.ExitError
	if !errors.As(err, &exit) {
		return errors.New("Xray could not start")
	}
	msg := strings.ToLower(string(output))
	switch {
	case strings.Contains(msg, "permission denied"):
		return errors.New("Xray received permission denied while opening a file")
	case strings.Contains(msg, "geosite") || strings.Contains(msg, "geoip") || strings.Contains(msg, "geodata"):
		return errors.New("Xray cannot load a required geo file or list")
	case strings.Contains(msg, "no such file") || strings.Contains(msg, "failed to read config"):
		return errors.New("Xray could not open the candidate configuration")
	case strings.Contains(msg, "failed to create new os thread") || strings.Contains(msg, "failed to create thread"):
		return errors.New("Xray could not create a thread inside the container")
	case strings.Contains(msg, "out of memory"):
		return errors.New("Xray ran out of memory")
	case strings.Contains(msg, "invalid uuid"):
		return errors.New("Xray rejected the UUID format")
	case strings.Contains(msg, "failed to build outbound"):
		return errors.New("Xray rejected the server profile or its transport")
	case strings.Contains(msg, "failed to build routing"):
		return errors.New("Xray rejected the routing rules")
	case strings.Contains(msg, "failed to build inbound"):
		return errors.New("Xray rejected the local listener")
	}
	if status, ok := exit.Sys().(syscall.WaitStatus); ok && status.Signaled() {
		return fmt.Errorf("Xray stopped on signal %d", status.Signal())
	}
	return fmt.Errorf("Xray validation failed with exit code %d", exit.ExitCode())
}
func missingXray(path string) error {
	info, err := os.Stat(path)
	if err != nil {
		if os.IsNotExist(err) {
			return errors.New("Xray executable is missing. Extract the container image again if the layer directory disappeared")
		}
		return errors.New("Xray executable cannot be read")
	}
	if info.IsDir() || info.Mode()&0o111 == 0 {
		return errors.New("Xray executable is not a runnable file")
	}
	return nil
}
func (s *service) validateFile(path string) error {
	if err := missingXray(s.binary); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, s.binary, "run", "-test", "-config", path)
	tail := &diagnosticTail{}
	cmd.Stdout = tail
	cmd.Stderr = tail
	err := cmd.Run()
	if err == nil {
		return nil
	}
	if ctx.Err() != nil {
		err = ctx.Err()
	}
	return xrayFailure(err, tail.data)
}

// Test a previously exported candidate, if present, without activating it.
func (s *service) checkSavedCandidate() {
	if err := missingXray(s.binary); err != nil {
		log.Printf("Xray diagnostic: %s", err)
	}
	path := s.path("candidate-check.json")
	if _, err := os.Stat(path); err != nil {
		path = s.path(".candidate.json")
		if _, err := os.Stat(path); err != nil {
			log.Print("Xray diagnostic: no saved candidate in config mount")
			return
		}
	}
	assetDir := env("XRAY_LOCATION_ASSET", "", filepath.Dir(s.binary))
	for _, name := range []string{"geoip.dat", "geosite.dat"} {
		if info, err := os.Stat(filepath.Join(assetDir, name)); err != nil || info.Size() == 0 {
			log.Printf("Xray diagnostic: missing or empty %s", name)
		}
	}
	data, err := read(path)
	if err != nil || !bytes.Contains(data, []byte(`"outbounds"`)) {
		log.Print("Xray diagnostic: saved candidate is unreadable or incomplete")
		return
	}
	if err = s.validateFile(path); err != nil {
		log.Printf("Xray diagnostic: %s", err)
		return
	}
	log.Print("Xray diagnostic: configuration OK; no changes applied by this check")
}
