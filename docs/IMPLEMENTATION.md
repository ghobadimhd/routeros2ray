# How RouterOS2Ray works

The app has two parts. The browser shows the settings. A Go service in the router container runs Xray. The same container holds both programs.

![The admin computer uses the web UI for Xray and WinBox for RouterOS. The app reads and writes settings on USB.](diagrams/control.png)

![The topology shows listeners, then policies, then profiles, then providers.](assets/editor-listeners.png)

## Two different jobs

**WinBox or the deploy script** changes RouterOS. They create the network, routes, firewall rules and container. The app shows the commands for the deployed parameters. You can still run those commands yourself. See [RouterOS commands explained](ROUTEROS.md).

**The web app** changes Xray. It can start and stop Xray inside its own container. It has no router password or RouterOS API client.

When you open the offline HTML file, the browser can edit a setup. Use **Settings** to export or restore a setup file. To apply it, open the router UI and restore or import the file.

## What is a profile?

A profile describes the remote VPN or proxy server. It includes a host, a port, a protocol, and any login details. The app supports VMess, VLESS, Trojan, Shadowsocks, SOCKS5, HTTP and Hysteria2. It reads supported links and Xray JSON. The public [v2rayN format handler](https://github.com/2dust/v2rayN/blob/master/v2rayN/ServiceLib/Handler/Fmt/FmtHandler.cs) is a reference for the link formats.

A **listener** is a local port. For example, your phone can use SOCKS5 at `192.168.88.1:2080`. The listener selects a reusable policy. Each policy chooses a default profile and ordered exceptions. Each profile selects its own providers. A second listener on port 2081 can use a different policy.

A **provider** is a path to the internet. A profile can use one provider or several. With several providers, the profile strategy chooses the path for each new connection: take turns, random, lowest probe delay, most stable probe, or default and backup. Direct traffic uses the provider chosen in **Settings → Direct provider**. If that field is empty, Direct uses the first provider. By default, Xray uses the first two providers for DNS when two are available. An extra provider can carry DNS if you set its resolver IP. You can choose a different source address for each path. Older settings use the address linked to the provider ID until you edit it. The ID still identifies the routing table and the profile selection. RouterOS uses that address to choose a route.

## What happens when you press Apply & restart?

1. The browser sends the draft to `POST /apply`. The service checks the revision to avoid overwriting changes from another tab.
2. The service checks the fields, ports and provider choices. It creates `/config/.candidate.json` and runs `xray run -test`. A failed check leaves the current Xray process running.
3. If the check passes, the service stops the old process and starts Xray with the new file. It tries to open each local TCP port.
4. If the ports open, the service saves `routeros2ray.json` and keeps the previous setup in `routeros2ray.previous`. If startup fails, the service tries to start the previous setup again.

A port check tells you that the local service is ready. Test a real website through the proxy to check the remote server and the provider.

The UI polls GET /status every ten seconds while visible. Test route starts a separate Xray process with loopback HTTP ports, one per selected provider. It measures an HTTPS request to www.gstatic.com/generate_204, reports the stage and time, and exits. Tests do not update routing.

**Speed test** on a profile uses the same separate Xray process and downloads from speed.cloudflare.com through each selected provider, one provider at a time. **Speed test** on a provider sends the download from that provider source address and does not use a profile. Each test opens four download connections, ignores the first 2 seconds, then measures for up to 8 seconds or 256 MiB. Speed is total bytes multiplied by 8, divided by the measured time, in Mbit/s. This is closer to `speedtest-cli` than a single short download. The certificate check uses the embedded Google Trust Services roots R1 and R4. Speed tests do not change production routing or balancer decisions.

The app can also run `POST /restart` and `POST /restore`. `GET /state` returns the settings and process status. It omits passwords and UUIDs. The browser sends requests to the same web address. The service checks the host and origin before accepting changes.

## Files and folders

| Location | Purpose |
| --- | --- |
| `cmd/routeros2ray/` | Start the service or print the offline HTML page. |
| `internal/service/` | Build Xray settings, manage the process, save files and report errors. |
| `internal/webui/` | HTML, CSS and JavaScript. Go embeds these files in the binary. |
| `tests/` | Browser logic tests. Go tests are next to the Go code. |
| `routeros/` | Scripts for manual use in WinBox. |
| `scripts/` | Download and verify data, then build the image and ZIP. |
| `docs/` | Guides and diagram sources. |
| `dist/VERSION/` | Files created by Make for that version. |
| `.cache/` | Downloaded build inputs. |

The browser preview uses the current draft. It shows the path for each listener, even if several listeners share one profile. It does not measure live traffic. The provider editor creates plain text commands. There is no API to run these commands on the router.

## Limits

The app imports supported parts of a configuration. It skips unsupported transports, authenticated LAN inbounds and arbitrary routing rules. A LAN listener uses port 2080 to 2095. The app supports up to 16 listeners, 64 policies and 320 profiles including migrated variants.

The USB folder stores private credentials. A hidden file starts with a dot. To list it in RouterOS, use `/file/print show-hidden where name~"candidate"`. Do not share the contents. The service logs a short error category instead of the full Xray output.

A new setup has no providers, server profiles, or listeners. Old setup files are upgraded when loaded. The service still reads `studio.json` and writes `routeros2ray.json`. The old built-in providers become ordinary editable records and keep their existing source IPs and RouterOS routing tables. An old pair balance setting now means all configured providers.

## How listener routing works

Each routing policy has a default profile and an optional ordered list of rules. Several listeners can use the same policy. Every custom rule includes that listener's inbound tag, so it cannot change what another listener does. A rule can match domain names or IPv4 addresses and ranges. The app sends matching traffic to a profile or to Xray's `freedom` outbound for Direct traffic. Each target profile uses its own provider selection. DNS is shared. Multiple rules using the same profile and provider set share its Xray outbounds.

Xray evaluates the rules from top to bottom. The app writes the shared block rules first, then the listener rules, then the shared Direct rules, and finally one default rule for each listener. When a listener has custom rules, the app lets Xray use sniffed domain names for routing while keeping the original destination for the connection.

Version 5 stores the ordered list with each policy. An older listener gets a policy with its existing rules. A profile used with different links gets one variant per provider selection. A RouterOS2Ray setup export keeps the routing rules. Importing a raw Xray profile or share link still imports the profile; it does not copy arbitrary Xray routing rules into the editor.

Xray shares one DNS resolver list across listeners. Resolver tags bind queries to each provider source IP; RouterOS policy routing takes care of the next hop.

## How a profile uses several providers

When a profile selects several providers, the default strategy is round robin without a health check. The editor calls this **Take turns**. **Random** works the same way. You can turn on **Skip failed providers** for those two strategies. Then Xray probes each selected provider and leaves a failed path out of new connections.

**Lowest delay** uses Xray `leastPing` and the background observatory. **Most stable** uses `leastLoad` and the burst observatory. **Default and backup** also uses `leastLoad`, but backup outbounds get a higher cost so the default provider stays preferred while it is healthy.

If the default fails a probe, exceeds **Maximum probe delay**, or exceeds **Allowed probe failure rate**, new connections move to a backup. When the default is healthy again, new connections return to it. Existing connections stay on the provider they started with.

The default probe interval is 10 seconds. The default probe timeout is 5 seconds. Blank delay and failure-rate fields mean no extra limit. If several profiles need probes, the app uses the shortest interval and timeout among them. The probe URL is `https://www.gstatic.com/generate_204`. Probe delay is not download speed. Path tests and speed tests still run in a separate Xray process and do not change these balancer decisions.

The topology stays visible on every tab. It shows listeners, then routing policies, then destination profiles, then providers. **Trace** filters which paths are drawn. Clicking a diagram component opens that component's settings and does not change Trace. A Direct box opens Settings, where the shared Direct rules are set. **Test route** and **Speed test** belong to a profile. Test route checks each provider used by that profile, and the result names that profile. Speed test measures download speed through that profile. A provider row and the provider card in the diagram have **Speed test** for raw speed without a profile. The provider card shows the route result with the profile name, the direct speed, and any profile speed measured through that provider. Each listener row has a destination box and **Explain route**. The online Explain route action evaluates TCP port 443 using a separate Xray process. It keeps DNS rules and replaces traffic outbounds with tagged blackholes. After a successful explanation, the matching listener, policy, profile or Direct branch, and providers are highlighted in the topology. The offline editor previews explicit rules and warns when DNS or geo data can change the result. A custom Direct rule has a separate branch from the policy to the first provider. Shared Direct exceptions are controlled in Settings. Listener edits open in a dialog. Profile and provider edits open on the same page as the rest of the draft.
