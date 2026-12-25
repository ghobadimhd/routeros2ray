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
VERSION := $(shell cat VERSION)
OUT := $(DIST)/$(VERSION)
NATIVE := $(OUT)/routeros2ray-$(VERSION)
ARM := $(OUT)/routeros2ray-linux-arm64-$(VERSION)
OFFLINE := $(OUT)/index-$(VERSION).html
IMAGE := $(OUT)/routeros2ray-$(VERSION).tar
ZIP := $(OUT)/routeros2ray-arm64-$(VERSION).zip
GO_FLAGS := -buildvcs=false -trimpath -ldflags="-s -w -X routeros2ray/internal/webui.version=$(VERSION)"
SOURCES := $(wildcard cmd/routeros2ray/*.go internal/service/*.go internal/service/*.crt internal/webui/*) go.mod VERSION
DIAGRAMS := $(patsubst %.dot,%.png,$(wildcard docs/diagrams/*.dot))
DOCS := README.md LICENSE $(wildcard docs/*.md) $(DIAGRAMS) $(wildcard docs/assets/*)
SCRIPTS := $(wildcard routeros/*.rsc) scripts/deploy.py
.PHONY: all diagrams build test integration check offline native arm64 image package clean help
all: test integration package
build: package
diagrams: $(DIAGRAMS)
docs/diagrams/%.png: docs/diagrams/%.dot
	dot -Tpng -Gdpi=120 $< -o $@
check: test integration
native: $(NATIVE)
arm64: $(ARM)
offline: $(OFFLINE)
image: $(IMAGE)
package: $(ZIP)
test: offline
	$(GO) test -buildvcs=false ./...
	$(NODE) tests/browser-test.mjs
	$(PYTHON) tests/deploy-test.py
integration: $(XRAY_TEST_BINARY) $(GEO_DIR)/geoip.dat $(GEO_DIR)/geosite.dat
	XRAY_TEST_BINARY="$(abspath $(XRAY_TEST_BINARY))" XRAY_LOCATION_ASSET="$(abspath $(GEO_DIR))" $(GO) test -buildvcs=false -count=1 -run TestXray ./internal/service
$(NATIVE): $(SOURCES)
	@mkdir -p $(@D)
	CGO_ENABLED=0 $(GO) build $(GO_FLAGS) -o $@ $(APP)
$(ARM): $(SOURCES)
	@mkdir -p $(@D)
	CGO_ENABLED=0 GOOS=linux GOARCH=arm64 $(GO) build $(GO_FLAGS) -o $@ $(APP)
$(OFFLINE): $(NATIVE)
	$< -offline > $@
$(CACHE)/Xray-linux-arm64-v8a.zip: scripts/assets.py
	$(PYTHON) $< arm64 $@
$(CACHE)/xray: scripts/assets.py
	$(PYTHON) $< native $@
$(CACHE)/geo/geoip.dat: scripts/assets.py
	$(PYTHON) $< geoip $@
$(CACHE)/geo/geosite.dat: scripts/assets.py
	$(PYTHON) $< geosite $@
$(IMAGE): $(ARM) $(XRAY_RELEASE) $(GEO_DIR)/geoip.dat $(GEO_DIR)/geosite.dat scripts/package.py scripts/assets.py VERSION
	$(PYTHON) scripts/package.py image $@ $< "$(XRAY_RELEASE)" "$(GEO_DIR)"
$(ZIP): $(IMAGE) $(OFFLINE) $(SCRIPTS) $(DOCS) scripts/package.py
	$(PYTHON) scripts/package.py bundle $@ $(filter-out scripts/package.py,$^)
clean:
	rm -rf -- $(DIST)
help:
	@echo 'make diagrams  Render the documentation diagrams with Graphviz'
	@echo 'make           Build all files and run tests'
	@echo 'make test      Go and browser tests without external downloads'
	@echo 'make offline   Standalone editor in dist/VERSION/index-VERSION.html'
	@echo 'make package   ARM64 container and WinBox release ZIP'
	@echo 'make clean     Remove dist/ and keep cached downloads'
