# RouterOS2Ray project guide

## Working agreement

- Use plain English in the UI and documentation. Many readers are not native English speakers.
- Preserve the lightweight Go service and embedded static UI. Avoid adding large runtimes or frameworks without a reason.
- Follow the user's current instructions. Do not use Ansible, SSH, SCP, SFTP, or tools that invoke SSH. Use the home-mikrotik MCP for router access.
- The MikroTik is the main home router. Inspect the live state before relying on old information. Back up before router changes and preserve a working rollback path. The user wants RouterOS route and firewall commands displayed for manual use, unless they explicitly authorize a change.
- Never put credentials, private configurations, or router backups into Git, logs, screenshots, or shared artifacts. Do not read the user's v2rayN profiles unless asked.
- Save requested work in this project. Check Git status and preserve changes made in other sessions.

## Project structure

- `cmd/routeros2ray/` starts the Go service or prints the offline editor.
- `internal/service/` owns settings, validation, migration, Xray generation and process management. `probe.go` tests individual paths, and `explain.go` evaluates routing using an isolated Xray process.
- `internal/webui/` is an embedded HTML, CSS and JavaScript editor. `page.go` specifies script load order. The same UI can export an offline setup.
- `routeros/` contains manual installation and removal scripts. Provider-specific commands are generated in `internal/webui/providers.js`.
- `tests/browser-test.mjs` checks editor behavior. Go tests are in `internal/service/`.
- `docs/GUIDE.md`, `docs/SETUP.md`, `docs/ROUTEROS.md`, `docs/IMPLEMENTATION.md` and `docs/BUILD.md` describe the editor, setup, commands and design. Pictures and clips are in `docs/assets/`.

## Configuration model

The intended path is provider → profile → routing policy → listener. A profile chooses one or more providers. With several providers, the profile strategy can take turns, pick at random, prefer the lowest probe delay, prefer the most stable probe, or keep one default provider with backups. Health checks use Xray observatory probes, not download Mbit/s. A policy has a default profile and ordered domain/IP exceptions. Multiple listeners can share a policy. Shared Direct and blocking rules also affect routing. Direct traffic uses the selected Direct provider, or the first provider when none is selected. Default DNS choices still follow the first provider.

Settings version 5 migrates earlier listener-specific provider/profile assignments. When the same old profile was used with different provider choices, migration creates variants. Preserve existing behavior and saved credentials when changing migration or applying a draft. The UI's topology is a preview, while tests run separately from production routing.

`Apply & restart` validates a candidate with Xray, starts it, saves settings and attempts rollback on failure. The UI polls status. Each path test runs in a separate Xray process and must not affect load-balancer decisions. HTTPS tests verify certificates using the embedded Google Trust Services roots in `internal/service/gts-root-r1.crt` and `internal/service/gts-root-r4.crt`. Profile speed tests use a separate Xray process. Provider speed tests send traffic from that provider source address and do not use a profile. Speed tests open four download connections, ignore the first 2 seconds, then report bytes divided by time.

## Build and verification

Run `make` for Go tests, browser-script tests, Xray validation and the ARM64 release. Each version is written to its own folder under `dist/`, for example `dist/4.0.14/routeros2ray-4.0.14.tar`, `dist/4.0.14/routeros2ray-arm64-4.0.14.zip` and `dist/4.0.14/index-4.0.14.html`. A later version does not replace files from an earlier one. Build assets are pinned and verified by `scripts/assets.py` and cached under `.cache/`.

For the Xray route-explanation regression test, run `ROUTEROS2RAY_LOOPBACK_TEST=1 make integration`. It needs loopback TCP access. The router image is built by `scripts/package.py`; keep RouterOS container extraction compatibility in mind. Test UI changes in a browser with synthetic data before deploying, then verify the live editor and SOCKS path when authorized.

## Last observed router state

This is context from the previous session, not a substitute for checking the router.

- MikroTik hAP ax³, RouterOS 7.25.3. The RouterOS2Ray container and its `br-dlx` / `veth-dlx` network were removed so the user can redeploy. The editor at `http://172.31.208.2:8090/` and SOCKS `192.168.88.1:2080` were down after that removal. USB files such as `usb1-part1/dlx-config` and old images were left in place. A backup named `before-routeros2ray-remove.backup` was saved on the router. Inspect the live state before generating or applying commands.
- Version 4.0.13 default names are container `routeros2ray`, bridge `br-routeros2ray`, VETH `veth-routeros2ray`, image `usb1-part1/routeros2ray.tar`, root `usb1-part1/routeros2ray-root`, config `usb1-part1/routeros2ray-config` and mount `ROUTEROS2RAY`.
- LTE 9 was observed on `ether4`, router WAN `192.168.9.2`, gateway `192.168.9.1`. LTE 7 was observed on `ether2`, WAN `192.168.7.2`, gateway `192.168.7.1`. Pishgaman was observed on `ether3`, WAN `192.168.8.2`, gateway `192.168.8.1`. Recheck before use.
- The existing admin computer was `192.168.88.102`. Confirm before using it in firewall commands.
- Other backups and previous container images may still exist on the router. Verify their presence and suitability before relying on them. RouterOS has intermittently needed a repull after extraction; wait for completion and verify the actual process and proxy.
