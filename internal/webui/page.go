// Package webui embeds the same page in the router service and the offline editor.
package webui

import (
	"bytes"
	"embed"
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"
)

//go:embed page.html style.css *.js logo-mark.png
var assets embed.FS

func asset(name string) []byte {
	data, err := assets.ReadFile(name)
	if err != nil {
		panic(err)
	}
	return data
}

var version = ""

func appVersion() string {
	if version != "" {
		return version
	}
	for _, name := range []string{"VERSION", filepath.Join("..", "..", "VERSION")} {
		data, err := os.ReadFile(name)
		if err == nil {
			if value := strings.TrimSpace(string(data)); value != "" {
				return value
			}
		}
	}
	return "dev"
}

// Page assembles the scripts in dependency order. The editor works offline.
func Page() []byte {
	var js bytes.Buffer
	for _, name := range []string{"base", "router", "providers", "listener-routes", "topology", "editor", "import", "service"} {
		js.Write(asset(name + ".js"))
	}
	page := bytes.Replace(asset("page.html"), []byte("/* CSS */"), asset("style.css"), 1)
	page = bytes.Replace(page, []byte(`<span id="appVersion">VERSION</span>`), []byte(`<span id="appVersion">`+appVersion()+`</span>`), 1)
	logo := []byte("data:image/png;base64," + base64.StdEncoding.EncodeToString(asset("logo-mark.png")))
	page = bytes.ReplaceAll(page, []byte("LOGO_MARK"), logo)
	return bytes.Replace(page, []byte("/* JS */"), js.Bytes(), 1)
}
