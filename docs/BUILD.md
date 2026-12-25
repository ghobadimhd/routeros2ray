# Build and test

Run the commands from the directory that contains the Makefile.

## Tools

The full build uses Linux x86-64, Go 1.22+, Node.js 18+, Python 3.9+, GNU Make, curl and Graphviz (`dot`). It does not need a Docker daemon, a router connection or a v2rayN installation.

```sh
make help
make
```

The first build needs internet access. Later builds can use the files in `.cache/`. If your Go cache is read-only, run `GOCACHE=/tmp/routeros2ray-go make`. The app version is in the `VERSION` file. The editor header and the container image tag use that number.

| Command | Result |
| --- | --- |
| `make` or `make all` | Run all tests and build the full release. |
| `make test` | Run Go unit tests and JavaScript tests. No downloads. |
| `make integration` | Check example configurations with the real Xray binary. |
| `make offline` | Create `dist/index-VERSION.html`. Open it in your browser. |
| `make native` | Build `dist/routeros2ray-VERSION` for the current computer. |
| `make arm64` | Build `dist/routeros2ray-linux-arm64-VERSION` for the router. |
| `make image` | Create `dist/lte-studio-v2-VERSION.tar`, the RouterOS image. |
| `make package` or `make build` | Create `dist/routeros2ray-arm64-VERSION.zip` with the image, editor, scripts and guides. |

`VERSION` is the number in the `VERSION` file. For example, version 4.0.8 creates `dist/lte-studio-v2-4.0.8.tar`.
| `make diagrams` | Build the diagrams from the Graphviz files in `docs/diagrams/`. |
| `make clean` | Remove `dist/`. Keep the download cache. |

## Build inputs

The download list and SHA-256 checks are in `scripts/assets.py`. The app uses:

- [Xray 26.12.22](https://github.com/XTLS/Xray-core/releases/tag/v26.12.22) for Linux ARM64. The x86-64 version runs the integration tests.
- [v2fly GeoIP](https://github.com/v2fly/geoip/releases/tag/202612050636) for IP ranges.
- [Iran-v2ray-rules GeoSite](https://github.com/Chocolate4U/Iran-v2ray-rules/releases/tag/202612241154) for domain lists. The app needs the Iran, private and advertising lists.

The app embeds the Google Trust Services R1 public certificate from the Mozilla CA bundle for the fixed HTTPS path test. Go also checks the system trust store when available. The build checks the archive before packing the image. When you change a version, change its SHA-256 value too. Remove only the old cached file and run `make` again. The tests use example credentials and do not connect to a VPN. To also check the route explanation with a local Xray process, run `R2R_LOOPBACK_TEST=1 make integration`. It needs permission to open a loopback TCP port.

For a build without downloads, provide the ARM64 ZIP and a folder with `geoip.dat` and `geosite.dat`. For the full test suite, also provide the native Xray binary.

```sh
make clean
make XRAY_RELEASE=/path/to/Xray-linux-arm64-v8a.zip \
     GEO_DIR=/path/to/geo \
     XRAY_TEST_BINARY=/path/to/xray
```

The ARM64 ZIP must match the pinned release. When you supply your own geo files, you are responsible for their source. The integration test checks that Xray can read the lists.

## What goes to the router?

Extract the release ZIP on your computer. Upload the TAR file. The build name includes the version. On the router, the usual name is still `lte-studio-v2.tar`. You can also use `scripts/deploy.py` as described in [SETUP.md](SETUP.md). The script copies the versioned build file to that router path. The four `.rsc` files remain available for a manual WinBox install. The editor and diagrams are also inside the ZIP for local use.

The native binary and the ARM64 binary are build outputs. You do not need to upload either one separately. The TAR contains the ARM64 app, Xray, its license, and the two data files.
