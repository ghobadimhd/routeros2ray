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
| `make offline` | Create `dist/VERSION/index-VERSION.html`. Open it in your browser. |
| `make native` | Build `dist/VERSION/routeros2ray-VERSION` for the current computer. |
| `make arm64` | Build `dist/VERSION/routeros2ray-linux-arm64-VERSION` for the router. |
| `make image` | Create `dist/VERSION/routeros2ray-VERSION.tar`, the RouterOS image. |
| `make package` or `make build` | Create `dist/VERSION/routeros2ray-arm64-VERSION.zip` with the image, editor, scripts, license and guides. |
| `make diagrams` | Build the diagrams from the Graphviz files in `docs/diagrams/`. |
| `make clean` | Remove `dist/`. Keep the download cache. |

`VERSION` is the number in the `VERSION` file. Each version is written to its own folder under `dist/`. For example, version 4.0.14 creates `dist/4.0.14/routeros2ray-4.0.14.tar`. A later version does not replace files from an earlier one.

The guides use the logo, screenshots and short clips in `docs/assets/`. Those files use example names. They do not contain a real setup.

## Build inputs

The download list and SHA-256 checks are in `scripts/assets.py`. The app uses:

- [Xray 26.12.22](https://github.com/XTLS/Xray-core/releases/tag/v26.12.22) for Linux ARM64. The x86-64 version runs the integration tests.
- [v2fly GeoIP](https://github.com/v2fly/geoip/releases/tag/202612050636) for IP ranges.
- [Iran-v2ray-rules GeoSite](https://github.com/Chocolate4U/Iran-v2ray-rules/releases/tag/202612241154) for domain lists. The app needs the Iran, private and advertising lists.

The app embeds the Google Trust Services R1 and R4 public certificates for HTTPS path tests and speed tests. R1 covers the path-test host. R4 covers speed.cloudflare.com. Speed tests open several download connections and measure bytes divided by time after a short warmup. Go also checks the system trust store when available. The build checks the archive before packing the image. When you change a version, change its SHA-256 value too. Remove only the old cached file and run `make` again. The tests use example credentials and do not connect to a VPN. To also check the route explanation with a local Xray process, run `ROUTEROS2RAY_LOOPBACK_TEST=1 make integration`. It needs permission to open a loopback TCP port.

For a build without downloads, provide the ARM64 ZIP and a folder with `geoip.dat` and `geosite.dat`. For the full test suite, also provide the native Xray binary.

```sh
make clean
make XRAY_RELEASE=/path/to/Xray-linux-arm64-v8a.zip \
     GEO_DIR=/path/to/geo \
     XRAY_TEST_BINARY=/path/to/xray
```

The ARM64 ZIP must match the pinned release. When you supply your own geo files, you are responsible for their source. The integration test checks that Xray can read the lists.

## What goes to the router?

Extract the release ZIP on your computer. Upload the TAR file. The build name includes the version. On the router, the usual name is still `routeros2ray.tar`. You can also use `scripts/deploy.py` as described in [SETUP.md](SETUP.md). The script copies the versioned build file to that router path. The four `.rsc` files remain available for a manual WinBox install. The editor and diagrams are also inside the ZIP for local use.

The native binary and the ARM64 binary are build outputs. You do not need to upload either one separately. The TAR contains the ARM64 app, Xray, its license, and the two data files.
