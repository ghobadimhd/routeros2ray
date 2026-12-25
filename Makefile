.DEFAULT_GOAL := all
.DELETE_ON_ERROR:
GO ?= $(shell command -v go)
PYTHON ?= $(shell command -v python3)
NODE ?= $(shell command -v node)
DIST := dist
CACHE := .cache
XRAY_RELEASE ?= $(CACHE)/Xray-linux-arm64-v8a.zip
GEO_DIR ?= $(CACHE)/geo
XRAY_TEST_BINARY ?= $(CACHE)/xray
APP := ./cmd/routeros2ray
GO_FLAGS := -buildvcs=false -trimpath -ldflags="-s -w"
SOURCES := $(wildcard cmd/routeros2ray/*.go internal/studio/*.go internal/studio/*.crt internal/webui/*) go.mod
DIAGRAMS := $(patsubst %.dot,%.png,$(wildcard docs/diagrams/*.dot))
DOCS := README.md $(wildcard docs/*.md) $(DIAGRAMS)
SCRIPTS := $(wildcard routeros/*.rsc)
.PHONY: all diagrams build test integration check offline native arm64 image package clean help
all: test integration package
build: package
diagrams: $(DIAGRAMS)
docs/diagrams/%.png: docs/diagrams/%.dot
	dot -Tpng -Gdpi=120 $< -o $@
check: test integration
native: $(DIST)/routeros2ray
arm64: $(DIST)/routeros2ray-linux-arm64
offline: $(DIST)/index.html
image: $(DIST)/lte-studio-v2.tar
package: $(DIST)/routeros2ray-arm64.zip
test: offline
	$(GO) test -buildvcs=false ./...
	$(NODE) tests/browser-test.mjs
integration: $(XRAY_TEST_BINARY) $(GEO_DIR)/geoip.dat $(GEO_DIR)/geosite.dat
	XRAY_TEST_BINARY="$(abspath $(XRAY_TEST_BINARY))" XRAY_LOCATION_ASSET="$(abspath $(GEO_DIR))" $(GO) test -buildvcs=false -count=1 -run TestXray ./internal/studio
$(DIST)/routeros2ray: $(SOURCES)
	@mkdir -p $(@D)
	CGO_ENABLED=0 $(GO) build $(GO_FLAGS) -o $@ $(APP)
$(DIST)/routeros2ray-linux-arm64: $(SOURCES)
	@mkdir -p $(@D)
	CGO_ENABLED=0 GOOS=linux GOARCH=arm64 $(GO) build $(GO_FLAGS) -o $@ $(APP)
$(DIST)/index.html: $(DIST)/routeros2ray
	$< -offline > $@
$(CACHE)/Xray-linux-arm64-v8a.zip: scripts/assets.py
	$(PYTHON) $< arm64 $@
$(CACHE)/xray: scripts/assets.py
	$(PYTHON) $< native $@
$(CACHE)/geo/geoip.dat: scripts/assets.py
	$(PYTHON) $< geoip $@
$(CACHE)/geo/geosite.dat: scripts/assets.py
	$(PYTHON) $< geosite $@
$(DIST)/lte-studio-v2.tar: $(DIST)/routeros2ray-linux-arm64 $(XRAY_RELEASE) $(GEO_DIR)/geoip.dat $(GEO_DIR)/geosite.dat scripts/package.py scripts/assets.py
	$(PYTHON) scripts/package.py image $@ $< "$(XRAY_RELEASE)" "$(GEO_DIR)"
$(DIST)/routeros2ray-arm64.zip: $(DIST)/lte-studio-v2.tar $(DIST)/index.html $(SCRIPTS) $(DOCS) scripts/package.py
	$(PYTHON) scripts/package.py bundle $@ $(filter-out scripts/package.py,$^)
clean:
	rm -rf -- $(DIST)
help:
	@echo 'make diagrams  Render the documentation diagrams with Graphviz'
	@echo 'make           Build all files and run tests'
	@echo 'make test      Go and browser tests without external downloads'
	@echo 'make offline   Standalone editor in dist/index.html'
	@echo 'make package   ARM64 container and WinBox release ZIP'
	@echo 'make clean     Remove dist/ and keep cached downloads'
