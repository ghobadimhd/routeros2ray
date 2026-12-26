# What the RouterOS commands do

![A SOCKS request reaches Xray and leaves through one of the configured providers.](diagrams/traffic.png)

The diagram shows two example providers, Fiber and LTE. In the app, you add your own providers. You can use the usable addresses on the deployed container subnet, except the gateway. The examples below use `bridge` as the LAN interface, `192.168.88.0/24` as the LAN, `172.31.208.0/29` as the container subnet, and RouterOS v7 with containers enabled. If you deploy a different bridge or subnet, use the commands from the **RouterOS** tab. Those commands follow the parameters in Settings.

![The RouterOS tab builds install, run and rule commands from Settings.](assets/editor-routeros.png)

The app shows the commands. You run them in WinBox. The app does not log in to the router.

| Command or setting | What it does |
| --- | --- |
| `/interface/bridge/add name=br-routeros2ray` | Makes a private bridge for the container. It stays separate from the home LAN. |
| `/interface/veth/add name=veth-routeros2ray ...` | Creates the container's network interface. `172.31.208.2` holds the web UI and listener ports. Never remove it. |
| `/ip/address/add ... interface=br-routeros2ray` | Assigns `172.31.208.1/29` to the router side of the private bridge. This is the container gateway. |
| `/ip/firewall/nat ... chain=dstnat` | Sends LAN connections on router ports `2080–2095` to the corresponding Xray listener ports. Adding this rule does not start a listener. |
| `/ip/firewall/filter ... jump-target=routeros2ray-forward` | Sends container traffic to its own firewall chain before the existing home firewall. Check that these jumps are before any FastTrack rule. FastTrack needs the main routing table. |
| `/container/mounts/add ... dst=/config` | Lets the service store its settings and backup on the USB drive. Use the actual disk name shown by `/disk/print`. |

Run `network.rsc` and `install.rsc` only during a fresh install. They create resources that all providers share. They do not add WAN addresses or provider routes. The installer restricts the UI to the admin LAN IP you set.

## Commands for one provider

Open **Providers → Router commands**. Use the commands from the app, which fill in the names and addresses for your provider.

1. **WAN address.** `/ip/address/print` checks the router-side address on the modem link. The modem's gateway is a different address. If you use DHCP, do not add a second address. For a static setup, use the subnet length from the modem configuration. Ping the gateway from the WAN IP before continuing.
2. **Routing table.** `/routing/table/add ... fib` creates a separate table for this provider. `/ip/route/add ... routing-table=... gateway=...@main` adds a default route in that table only. `@main` tells RouterOS where to look up the gateway. After the update, make sure `immediate-gw` names the WAN interface you entered.
3. **Routing rule.** `/routing/rule ... src-address=.../32 ... action=lookup-only-in-table` matches the source address Xray uses for the provider. If the provider route is down, this rule does not send that traffic through the main default route. The shared rule for LAN destinations goes first so replies can reach your LAN.
4. **Firewall.** The provider's forward rule allows only its assigned container source to use the chosen WAN interface. A separate rule allows that source to reach the home LAN. Both go before the container chain's final drop. The shared rules keep replies out of FastTrack and restrict management access.
5. **Source NAT.** `action=src-nat ... to-addresses=...` makes the modem see the router's WAN address. Put this rule before the usual masquerade rule. If you edit the WAN address or interface, test with new connections because existing connections can keep their original NAT mapping.
6. **Container address.** Check `veth-routeros2ray`. Restart the app container only if you must add an address to the VETH. Keep the management address and any existing source addresses when you update the list.

The generated setup block checks for the expected shared rules and uses the existing rule comments to update a provider. It does not change the main default route. Run the steps from a wired WinBox session in Safe Mode. Apply and test the app configuration separately.

When you choose multiple providers on a profile, the default strategy takes turns for new VPN connections. This works without an external health check. If a link fails, connections assigned to it can fail too. You can also choose **Random**, **Lowest delay**, **Most stable**, or **Default and backup**. Those health-aware modes run inside Xray. They do not add RouterOS routes or firewall rules. Parallel connections can use different providers. A single TCP stream does not combine their speeds. Direct traffic uses the provider selected in Settings. If none is selected, Direct uses the first configured provider. Xray chooses its DNS servers from the app settings. RouterOS only routes the DNS packets by their container source address. See [Change Xray DNS](SETUP.md#change-xray-dns) and [Use the editor](GUIDE.md).
