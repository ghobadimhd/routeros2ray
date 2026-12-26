# Install RouterOS2Ray on MikroTik

Use this guide on a router that already has a LAN bridge and firewall jumps to `home-input`. You add providers in the app after the container starts. The editor is at http://172.31.208.2:8090/. LAN devices use a different address, for example SOCKS5 at `192.168.88.1:2080`.

![The editor after an example setup is loaded.](assets/editor-listeners.png)

## Start here

Build with `make`, or extract the release ZIP. See [BUILD.md](BUILD.md). Read [GUIDE.md](GUIDE.md) for the editor, and [ROUTEROS.md](ROUTEROS.md) before you change firewall or routing rules.

Use WinBox over a wired LAN, or the deploy script in `scripts/deploy.py`. Save a router backup and copy it to your computer. The examples use the default names. Check your own disk name and addresses first.

Default names in version 4.0.13 and later:

| Item | Default |
| --- | --- |
| Container | `routeros2ray` |
| Image on the router | `usb1-part1/routeros2ray.tar` |
| Config folder | `usb1-part1/routeros2ray-config` |
| Root folder | `usb1-part1/routeros2ray-root` |
| Bridge and VETH | `br-routeros2ray`, `veth-routeros2ray` |
| Firewall chain | `routeros2ray-forward` |

The files in `routeros/` still say `disk1`. Replace `disk1` with the mounted partition name from `/disk/print`, for example `usb1-part1`. The editor and the deploy script already use `usb1-part1` unless you change Settings.

## Deploy script

`scripts/deploy.py` prints RouterOS commands from a set of parameters. Every parameter has a default. The script does not change the router unless you pass `--apply`.

```sh
python3 scripts/deploy.py
python3 scripts/deploy.py --phase install
python3 scripts/deploy.py --phase run
python3 scripts/deploy.py --phase rules
python3 scripts/deploy.py --phase install run rules --apply
python3 scripts/deploy.py --disk usb1-part1 --container-bridge br-routeros2ray --lan-cidr 192.168.88.0/24
```

Each phase can be run again. Existing bridges, containers, mounts and rules are reused or updated. Duplicate managed rules are reduced to one. The image is copied only if it is missing, unless you pass `--force-copy`.

The phases are:

1. **install** — create the config directory and copy the image tar file.
2. **run** — create the private bridge and VETH, then create and start the container.
3. **rules** — create or repair the firewall, routing rule and listener forwarding. This is the most critical phase. The script saves a backup first.

`--apply` uses the RouterOS REST API on the `www` service. Set `ROUTEROS_PASSWORD` in the environment. Do not put the password in Git. The script serves the local image over HTTP so the router can fetch it. It does not use SSH, SCP or SFTP.

After you deploy, enter the same values under **Settings → Deployed router parameters**. The **RouterOS** tab then shows the matching commands.

## Checks before a new installation

This example uses a hAP ax³ with RouterOS 7.25.3. The scripts keep the main default route.

```routeros
/system/device-mode/print
/disk/print detail
/ip/address/print
/ip/route/print detail where active
/container/print
/interface/veth/print
/file/print where name="usb1-part1/routeros2ray-config"
```

Check that container mode is on and the USB drive has at least 500 MiB free. Make sure ports 2080–2095 are free. Check that `172.31.208.0/29` is free if this is a new private network.

If the config folder is missing, create it once:

```routeros
/file/add name=usb1-part1/routeros2ray-config type=directory
```

Edit `adminIP` in `install.rsc`. Use the reserved LAN IP of your computer. The example uses `192.168.88.102`. Only this IP can open the web app.

The build creates `dist/VERSION/routeros2ray-VERSION.tar`. Upload that file to the USB drive as `routeros2ray.tar`, or use the deploy script. For a manual install, upload the four `.rsc` files to the top level of WinBox Files.

## Manual installation

Do not run `install.rsc` over an existing `routeros2ray` container.

1. If the RouterOS2Ray network already exists, skip `network.rsc`. Otherwise press Ctrl+X in WinBox Terminal to enter Safe Mode. Check for the `<SAFE>` prompt. Run the dry run first. If it reports an error, stop. Press Ctrl+D to undo Safe Mode changes.

```routeros
/import file-name=network.rsc verbose=yes dry-run=yes
```

```routeros
/import file-name=network.rsc verbose=yes
/ip/route/print detail where dst-address=0.0.0.0/0
```

Confirm the main default routes did not change, and check ordinary LAN internet access.

2. Check the installer and import it once. It adds a LAN-only port range, a management rule for your computer, and the new container. Wait until extraction finishes and the status is `S` (stopped).

```routeros
/import file-name=install.rsc verbose=yes dry-run=yes
/import file-name=install.rsc verbose=yes
/container/print detail where name=routeros2ray
```

3. Start the service. A new install has no providers, profiles, or listeners.

```routeros
/container/start [find where name=routeros2ray]
/container/print detail where name=routeros2ray
/log/print where topics~"container"
```

If Apply says the Xray executable is missing, or the log says a layer is missing, extract the image again, wait until extraction finishes, then start the container:

```routeros
/container/repull [find where name=routeros2ray] file=usb1-part1/routeros2ray.tar
/container/print where name=routeros2ray
/container/start [find where name=routeros2ray]
/log/print where topics~"container"
```

Keep the USB config folder. After the editor opens, reload the page and apply the setup. The deploy script waits until the container is running and retries one repull when RouterOS reports a missing layer.

Open http://172.31.208.2:8090/ from the selected admin computer. On a fresh install, add a provider and run its commands, add or import a profile, choose its providers, add a policy and a listener, then apply. Verify proxy connectivity and normal LAN access:

```bash
curl --noproxy '' --proxy socks5h://192.168.88.1:2080 --max-time 25 -sS -o /dev/null -w '%{http_code}\n' https://www.gstatic.com/generate_204
```

Repeat for the other configured ports. When satisfied, enable start-on-boot and press Ctrl+X to commit Safe Mode.

```routeros
/container/set [find where name=routeros2ray] start-on-boot=yes
```

## Update an older installation

Keep the USB config folder. Copy `routeros2ray.json` or the older `studio.json`, the matching previous file if present, and the previous image to your computer first. The service still reads `studio.json` and the older `DLX_BIND` and `DLX_LISTEN` variables.

A container created before the rename may still be named `lte-studio-v2`. Use the name printed by `/container/print`. Stop that container and wait for `S` (stopped). Then repull with the new tar, using your disk name:

```routeros
/container/repull [find where name=lte-studio-v2] file=usb1-part1/routeros2ray.tar
/container/print where name=lte-studio-v2
```

Wait until extraction finishes, start the container, and test it. An image-only update does not rename the old bridge, VETH, or firewall comments. Do not run the new rule commands on a router that still has the older DLX or Studio2 objects until those objects are renamed or removed.

Version 4.0.7 and earlier created the container with its own `layer-dir`. On RouterOS 7.25.3, those extracted files could disappear after a stop. New commands do not set `layer-dir`. A repull does not remove the old value, so create the container again once.

Export your setup from Settings first. The `/container/config` line is a global setting. Skip it if other containers need it.

```routeros
/container/stop [find where name=routeros2ray]
/container/print where name=routeros2ray
```

Wait for `S` (stopped), then remove the container and wait until it is gone.

```routeros
/container/remove [find where name=routeros2ray]
/container/config/set layer-dir=""
/container/add name=routeros2ray file=usb1-part1/routeros2ray.tar interface=veth-routeros2ray root-dir=usb1-part1/routeros2ray-root mountlists=ROUTEROS2RAY envlists=ROUTEROS2RAYENV memory-max=268435456 start-on-boot=no logging=yes
/container/print detail where name=routeros2ray
```

Wait for extraction to finish, then start it.

## Rollback

Stop the container, wait for stopped, then import `remove.rsc`. Use `remove-network.rsc` only if no other container uses the RouterOS2Ray network. Files on the USB drive stay available.

```routeros
/container/stop [find where name=routeros2ray]
/container/print detail where name=routeros2ray
```

```routeros
/import file-name=remove.rsc verbose=yes
```

The image uses the official Xray 26.12.22 ARM64 binary and compatible geo assets.

## Add or edit providers

1. In **Providers**, choose **Add provider**. Enter the WAN interface, the router's IPv4 address on that interface, and the modem gateway. Enter a free **Container source IPv4** address from 172.31.208.2 to 172.31.208.6. Each provider needs a different address. Keep 172.31.208.2 on the VETH for the editor and listeners.
2. Open **Router commands**. Check the WAN address and gateway in WinBox. If the router already has the address, do not add it again. Run the setup block in Safe Mode. Check that the new route is active and that `immediate-gw` shows the intended interface.
3. If the provider source is missing from `veth-routeros2ray`, stop only the app container. Wait until it has stopped. The `address=` command replaces the full list, so keep every existing address. Start the app and return to the same browser tab.
4. Test each provider with **Test route** on the profile. Use **Speed test** on the profile to measure download speed through the VPN path. Use **Speed test** on the provider to measure raw speed without a profile.

![Providers and their Router commands.](assets/editor-providers.png)

For removal, copy **Removal** commands before deleting a provider if you want to clean up its RouterOS rules. Reassign and apply all affected listeners, then test before running cleanup. Do not clean up a provider that the running configuration still uses.

For a fresh-install uninstall, stop the container, run the removal commands for each provider, and then run `remove.rsc` and `remove-network.rsc` as needed. Keep your router backup until the setup and ordinary LAN internet are both working.

## Choose how a profile uses providers

Open **Profiles → Edit**. If the profile uses more than one provider, choose **How to use providers**.

**Take turns** is the default. New connections use the selected providers in order. If one link fails, connections assigned to it can fail too. You can turn on **Skip failed providers** so new connections avoid a provider that fails the probe.

You can also choose **Random**, **Lowest delay**, **Most stable**, or **Default and backup**. **Default and backup** keeps one **Default provider** and moves new connections to a backup if the default fails the probe, exceeds the maximum probe delay, or has too many failed probes. These checks use a small HTTPS probe. They do not fail over from download speed.

Apply the draft after you change the strategy. RouterOS does not need new routes or firewall rules for this. See [Use the editor](GUIDE.md) for the probe fields.

## Measure download speed

**Speed test** on a profile measures each selected provider through that VPN path. **Speed test** on a provider measures raw speed from that provider source address, without a profile. The test opens four download connections, ignores the first 2 seconds, and then measures for up to 8 seconds. Speed is total bytes divided by the measured time. The test does not change routing.

A profile speed test measures each provider separately. It does not measure the combined strategy. Two providers do not add their download speeds together.

## Send one listener to more than one profile

In **Routing policies**, choose **Default profile** and add rules. In **Listeners**, choose the policy. More than one listener can use the same policy. On a listener row, enter a domain or IPv4 address and choose **Explain route**.

![Example Home policy with an IP rule and a domain rule.](assets/editor-policies.png)

| Order | Match type | Match values | Send to |
| --- | --- | --- | --- |
| 1 | IPv4 address or range | `203.0.113.4, 198.51.100.0/24` | **Direct** |
| 2 | Domain | `*.ir` | Your second Xray profile |
| If nothing else matches | | | Your default Xray profile |

The IP rule goes first in this example so it wins if a request matches both rules. `*.ir` matches names ending in `.ir`, such as `example.ir`. A name without `*.` is exact: `example.org` does not match `www.example.org`. If you need both an exact name and its subdomains, enter `example.org, *.example.org`. The IP addresses in the table are examples.

A rule that sends traffic to a profile uses the providers selected on that profile. **Direct** skips the proxy and uses the provider chosen in **Settings → Direct provider**. If you have not chosen one, Direct uses the first provider. The shared advertising and UDP 443 blocks run first. After your custom rules, existing shared Direct settings still apply. An explicit `*.ir` rule can use a profile even if the shared Iran Direct setting is on.

Use **Apply & restart**, then test from a device using that listener. For SOCKS testing, pass `socks5h://` to `curl` so Xray receives the domain name. When the client only sends an IP, a domain rule can match only if Xray can see the domain in the HTTP or TLS request.

Existing setups work without new routing rules. RouterOS does not need new routes or firewall rules for this feature.

## Change Xray DNS

Open **Providers → Edit** for a provider and enter an optional **DNS resolver IPv4** address. Save the provider and select **Apply & restart**. The first provider handles the primary resolver.

The first provider supplies Xray's primary resolver. Its custom address also replaces `8.8.8.8` for the special domain lookup rules. The second provider can have its own resolver. Any additional provider joins the resolver list only if you enter an address. If you leave the fields blank, the app keeps its old defaults.

Xray shares this resolver list across listeners. The setting does not change the DNS server that your router gives LAN devices through DHCP. It also does not change DNS queries that a client resolves locally before sending traffic to the proxy.
