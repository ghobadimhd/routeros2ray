# RouterOS2Ray · MikroTik hAP ax³

Use this guide on a router with the LAN and firewall described below. You can configure each provider in the app after installing it. The editor runs at http://172.31.208.2:8090/. It is separate from the LAN SOCKS address 192.168.88.1:2080.

## Start here

Build with `make` or extract the release ZIP. See [BUILD.md](BUILD.md) for the build steps. Use [ROUTEROS.md](ROUTEROS.md) to understand the rules before installing.

Use WinBox over a wired LAN, or the deploy script in `scripts/deploy.py`. Save a backup and download it to your computer. The examples use the home network. Check your own addresses first.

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

## One-time installation

This example uses a hAP ax³ with RouterOS 7.25.3. It needs a LAN named `bridge` and firewall jumps to `home-input`. The scripts keep the main default route.

```routeros
/system/device-mode/print
/disk/print detail
/ip/address/print
/ip/route/print detail where active
/container/print
/interface/veth/print
/file/print where name="disk1/routeros2ray-config"
```

Check that container mode is on and the USB drive has at least 500 MiB free. Make sure ports 2080–2095 are free.

Use the mounted partition name. For example, if you see `usb1-part1`, replace every `disk1` in install.rsc and in these commands with `usb1-part1`. If the config folder is missing, create it once:

```routeros
/file/add name=disk1/routeros2ray-config type=directory
```

Edit `adminIP` in install.rsc. Use the reserved LAN IP of your computer. The example uses 192.168.88.102. Only this IP can open the web app.

The build creates `dist/VERSION/routeros2ray-VERSION.tar`. Upload that file to the USB drive as `routeros2ray.tar`, or use the deploy script. Upload the four `.rsc` files to the top level of WinBox Files.

**Updating an existing installation?** Keep the USB config folder. If the existing container works, you can update the image without reinstalling your rules. Copy `studio.json` or `routeros2ray.json`, the matching previous file if present, and the previous image to your computer first. The service still reads `studio.json` and the older `DLX_BIND` and `DLX_LISTEN` variables. An old balanced listener becomes a policy whose profile uses all providers in the saved setup. If you already have Pishgaman or another provider saved, those connections can use it immediately after upgrade. A container created before this rename may still be named `lte-studio-v2`. Use the name printed by `/container/print`. Stop the container and wait for `S` (stopped). Run the following command using your actual disk name and container name. Wait until extraction finishes and the status returns to `S`, then start the container and test it.

```routeros
/container/repull [find where name=lte-studio-v2] file=usb1-part1/routeros2ray.tar
/container/print where name=lte-studio-v2
```

New installs use the container name `routeros2ray`, the image name `routeros2ray.tar`, and the RouterOS2Ray comments in the generated commands. Do not run the new rule commands on a router that still has the older DLX or Studio2 rules until you have renamed those objects.

For a new installation, continue below. Do not run install.rsc over an existing container.

1. If the RouterOS2Ray network already exists, skip network.rsc. Otherwise check that 172.31.208.0/29 is free. Press Ctrl+X in WinBox Terminal to enter Safe Mode. Check for the <SAFE> prompt. Run the dry run first. If it reports an error, stop. Press Ctrl+D to undo Safe Mode changes.

```routeros
/import file-name=network.rsc verbose=yes dry-run=yes
```

```routeros
/import file-name=network.rsc verbose=yes
/ip/route/print detail where dst-address=0.0.0.0/0
```

Confirm the main default routes did not change and check ordinary LAN internet access. If the RouterOS2Ray network already existed, enter Safe Mode now.

2. Check the installer and import it once. It adds a LAN-only port range, a management rule for your computer and the new container. Wait for extraction to finish.

```routeros
/import file-name=install.rsc verbose=yes dry-run=yes
/import file-name=install.rsc verbose=yes
/container/print detail where name=routeros2ray
```

3. If the old dlx-xray container exists, record its start-on-boot value, then stop it and set start-on-boot=no. Both containers use veth-routeros2ray and cannot run together. If the first LTE Studio editor exists, stop it too and disable its start-on-boot. Keep both old entries for recovery. Wait until the old Xray is stopped.

```routeros
/container/stop [find where name=dlx-xray]
/container/set [find where name=dlx-xray] start-on-boot=no
```

4. Start the new service. The app can migrate a supported earlier dual-LTE xray-production.json automatically. If there is no saved setup, the UI starts with no providers, profiles, or listeners.

```routeros
/container/start [find where name=routeros2ray]
/container/print detail where name=routeros2ray
/log/print where topics~"container"
```

If Apply says the Xray executable is missing, or the log says a layer is missing, the editor can still open because the app process already started. Extract the image again, wait until extraction finishes, then start the container:

```routeros
/container/repull [find where name=routeros2ray] file=usb1-part1/routeros2ray.tar
/container/print where name=routeros2ray
/container/start [find where name=routeros2ray]
/log/print where topics~"container"
```

Keep the USB config folder. After the editor opens, reload the page and apply the setup again. The deploy script waits until the container is running and retries one repull when RouterOS reports a missing layer.

### Remove an old layer directory

Version 4.0.7 and earlier created the container with its own `layer-dir`. On RouterOS 7.25.3, the extracted files in that directory could disappear, so the container needed a repull after a stop. New commands do not set `layer-dir`. A repull does not remove the old value, so create the container again once. This stops the proxy for a short time.

Export your setup from Settings first and keep the USB config folder. The `/container/config` line is a global setting. Skip it if other containers need it.

```routeros
/container/stop [find where name=routeros2ray]
/container/print where name=routeros2ray
```

Wait for `S` (stopped), then remove the container and wait until it is gone. Use your own disk and interface names.

```routeros
/container/remove [find where name=routeros2ray]
/container/config/set layer-dir=""
/container/add name=routeros2ray file=usb1-part1/routeros2ray.tar interface=veth-routeros2ray root-dir=usb1-part1/routeros2ray-root mountlists=ROUTEROS2RAY envlists=ROUTEROS2RAYENV memory-max=268435456 start-on-boot=no logging=yes
/container/print detail where name=routeros2ray
```

Wait for extraction to finish, then start it. After at least 5 minutes, stop and start it once more to check that it no longer needs a repull.

Open http://172.31.208.2:8090/ from the selected admin PC. Bypass any client proxy for that address. On a fresh install, add a provider and run its commands (see below), add or import a profile, then choose its providers, add a policy and a listener, then review and apply the changes. Verify proxy connectivity and normal LAN access. For a SOCKS listener, use:

```bash
curl --noproxy '' --proxy socks5h://192.168.88.1:2080 --max-time 25 -sS -o /dev/null -w '%{http_code}\n' https://www.gstatic.com/generate_204
```

Repeat for the other configured ports. When satisfied, enable start-on-boot and press Ctrl+X to commit Safe Mode.

```routeros
/container/set [find where name=routeros2ray] start-on-boot=yes
```

## Rollback

Stop the new container, wait for stopped, then import remove.rsc. If the previous Xray container existed, restore its original startup setting and start it. Only use remove-network.rsc if this was a fresh install and no other containers use the RouterOS2Ray network. Files on the USB drive stay available.

```routeros
/container/stop [find where name=routeros2ray]
/container/print detail where name=routeros2ray
```

```routeros
/import file-name=remove.rsc verbose=yes
```

The image uses the official Xray 26.12.22 ARM64 binary and compatible geo assets. Check live tunnel connectivity and memory usage on the router.

## Add or edit providers

1. In **Providers**, choose **Add provider**. Enter the WAN interface, the router's IPv4 address on that interface, and the modem gateway. Use **Edit** to change these fields on the same page. Enter a free **Container source IPv4** address from 172.31.208.2 to 172.31.208.6. Each provider needs a different address. The table name stays the same when you edit the source. Keep 172.31.208.2 on the VETH for the editor and listeners.
2. Open **Router commands**. Check the WAN address and gateway in WinBox. If the router already has the address, do not add it again. Run the setup block in Safe Mode. Check that the new route is active and that `immediate-gw` shows the intended interface.
3. If the provider source is missing from `veth-routeros2ray`, stop only the app container. Wait until it has stopped. The `address=` command replaces the full list, so keep every existing address. Start the app and return to the same browser tab. It keeps pending provider additions and edits across that reload. Make other draft changes after the container is back up.
4. Test each provider with **Test route** on the profile, or from the Profiles column in the topology. Use **Speed test** on the profile to measure download speed through the VPN path. Use **Speed test** on the provider, including the provider card in the diagram, to measure raw speed without a profile. The provider card then shows the direct speed and the profile speed, and a route test names the profile it used. The provider test needs that provider source address on the container interface. Select the providers you want to share. Xray takes turns using those providers for new VPN connections. If a provider goes offline, select a working provider until the link returns. One download connection still uses one provider.

For removal, copy **Removal** commands before deleting a provider if you want to clean up its RouterOS rules. Reassign and apply all affected listeners, then test before running cleanup. If you remove the last provider, you can edit the draft, but you need a replacement provider and a valid listener before you can apply. Do not clean up a provider that the running configuration still uses.

For a fresh-install uninstall, stop the container, run the removal commands for each provider, and then run `remove.rsc` and `remove-network.rsc` as needed. Keep your router backup until the setup and ordinary LAN internet are both working.

## Send one listener to more than one profile

In **Routing policies**, choose **Default profile** and add rules. In **Listeners**, choose the policy. More than one listener can use the same policy. On a listener row, enter a domain or IPv4 address and choose **Explain route** to see which path that listener uses.

| Order | Match type | Match values | Send to |
| --- | --- | --- | --- |
| 1 | IPv4 address or range | `203.0.113.4, 198.51.100.0/24` | **Direct (first provider)** |
| 2 | Domain | `*.ir` | Your second Xray profile |
| If nothing else matches | | | Your default Xray profile |

The IP rule goes first in this example so it wins if a request matches both rules. `*.ir` matches names ending in `.ir`, such as `example.ir`. A name without `*.` is exact: `example.org` does not match `www.example.org`. If you need both an exact name and its subdomains, enter `example.org, *.example.org`. The IP addresses in the table are examples; replace them with yours.

A rule that sends traffic to a profile uses the providers selected on that profile. **Direct** skips the proxy and uses the first provider in **Providers**. The shared advertising and UDP 443 blocks run first. After your custom rules, existing shared Direct settings still apply. An explicit `*.ir` rule can use a profile even if the shared Iran Direct setting is on.

Use **Apply & restart**, then test from a device using that listener. For SOCKS testing, pass `socks5h://` to `curl` so Xray receives the domain name. When the client only sends an IP, a domain rule can match only if Xray can see the domain in the HTTP or TLS request. IPv4 rules can match the destination IP or an IPv4 address Xray resolves for a domain.

Existing setups work without new routing rules. RouterOS does not need new routes or firewall rules for this feature. If you roll back to an older app image after saving rules, restore the settings file you backed up before the upgrade.

## Change Xray DNS

Open **Providers → Edit** for a provider and enter an optional **DNS resolver IPv4** address. Save the provider and select **Apply & restart**. The first provider handles the primary resolver. Check the DNS address under Providers.

The first provider supplies Xray's primary resolver. Its custom address also replaces `8.8.8.8` for the special domain lookup rules. The second provider can have its own resolver. Any additional provider joins the resolver list only if you enter an address. If you leave the fields blank, the app keeps its old defaults. With only one provider and no custom address, that provider carries all the default resolvers.

Xray shares this resolver list across listeners. The setting does not change the DNS server that your router gives LAN devices through DHCP. It also does not change DNS queries that a client resolves locally before sending traffic to the proxy. If an older provider firewall only allows its former DNS server, check **Router commands** for that provider before using a new resolver. The resolver must accept DNS traffic via the selected provider.
