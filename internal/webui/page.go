// Package webui embeds the same page in the router service and the offline editor.
package webui

import (
	"bytes"
	"embed"
)

//go:embed page.html style.css *.js
var assets embed.FS

func asset(name string) []byte {
	data, err := assets.ReadFile(name)
	if err != nil {
		panic(err)
	}
	return data
}

// Page assembles the scripts in dependency order. The editor works offline.
func Page() []byte {
	var js bytes.Buffer
	for _, name := range []string{"base", "providers", "listener-routes", "topology", "editor", "import", "service"} {
		js.Write(asset(name + ".js"))
	}
	page := bytes.Replace(asset("page.html"), []byte("/* CSS */"), asset("style.css"), 1)
	return bytes.Replace(page, []byte("/* JS */"), js.Bytes(), 1)
}
