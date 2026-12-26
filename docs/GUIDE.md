# Use the RouterOS2Ray editor

This guide shows the editor with example data. Your own setup starts empty. Install the container first if it is not running. See [SETUP.md](SETUP.md).

The pictures use two example providers, Fiber and LTE, two example profiles, and two listeners. The addresses are examples. They are not a live home network.

## What you are setting up

A LAN device connects to a listener, for example SOCKS5 at `192.168.88.1:2080`. The listener uses a routing policy. The policy chooses a default profile and can send some destinations another way. The profile chooses one or more internet providers. Xray then leaves the container through that provider.

![A SOCKS request reaches Xray and leaves through one of the configured providers.](diagrams/traffic.png)

Read the diagram from top to bottom. The LAN device does not choose the VPN server. The listener, policy and profile do that. RouterOS only sends the container source address out through the matching modem.

## Open the editor

On the router, open http://172.31.208.2:8090/ from the admin computer named in Settings. Bypass any client proxy for that address.

You can also open the offline file `dist/VERSION/index-VERSION.html`. The offline editor can change a draft and export a setup file. It cannot start Xray or run RouterOS commands. Restore the file in the router editor, then choose **Apply & restart**.

The header shows the app name, version, and the current tab. **Route topology** stays visible on every tab.

## Add providers first

Open **Providers** and choose **Add provider**. Enter the WAN interface, the router address on that link, and the modem gateway. Give each provider a free container source address from `172.31.208.2` to `172.31.208.6`. Keep `172.31.208.2` for the editor and listeners.

![The Providers tab lists each internet link and its Router commands.](assets/editor-providers.png)

After you save a provider, open **Router commands** and run those commands in WinBox Safe Mode. The editor does not change the router. Open **Settings** and choose **Direct provider** if Direct traffic should use a provider other than the first one.

## Add profiles

Open **Profiles**. Use **Import profiles** for a share link or supported Xray JSON, or use **Add profile**. Then edit the profile and choose its providers.

![The Profiles tab lists VPN servers and the providers each profile uses.](assets/editor-profiles.png)

If you select more than one provider, choose **How to use providers**. **Take turns** is the default. Existing setups keep that behavior.

| Choice | What it does |
| --- | --- |
| **Take turns** | New connections use the selected providers in order. |
| **Random** | Each new connection picks one selected provider at random. |
| **Lowest delay** | Xray probes each selected provider and uses the path with the lowest probe delay. |
| **Most stable** | Xray probes each selected provider and prefers the more stable paths. |
| **Default and backup** | New connections use the default provider while it is healthy. If that provider fails, new connections move to a backup. They return when the default is healthy again. |

**Take turns** and **Random** can also **Skip failed providers**. Any choice that probes providers can set **Probe interval** from 10 to 120 seconds. The default is 10 seconds.

**Default and backup** needs a **Default provider**. New connections stay on that provider while it is healthy.

For **Most stable** and **Default and backup**, you can also set:

- **Probe timeout**, from 1 to 15 seconds. The default is 5 seconds.
- **Maximum probe delay**, from 100 to 10000 milliseconds. Leave it blank for no limit.
- **Allowed probe failure rate**, from 0.05 to 0.95. Leave it blank for no limit.

These probes check whether a small HTTPS request succeeds and how long it takes. They do not measure download Mbit/s. A path can answer the probe quickly and still be slow for a download. A strategy change applies to new connections. A download that already started stays on its current provider.

One download still uses one provider. Two providers do not add their speeds together.

**Test route** and **Speed test** work in the router editor. They stay disabled in the offline file. **Speed test** opens four download connections, ignores the first 2 seconds, then measures for up to 8 seconds. The result is total bytes divided by the measured time.

## Create a routing policy

Open **Routing policies**. Choose a default profile. Add rules only when some destinations should take another path.

![A Home policy sends two example IP ranges Direct and *.ir through Work VPN.](assets/editor-policies.png)

In this example, the Home policy uses Home VPN by default. The first rule sends two example IP ranges Direct. The second rule sends names ending in `.ir` through Work VPN. The first matching rule wins.

## Add a listener

Open **Listeners** and choose **Add listener**. Pick a free port from 2080 to 2095 and a policy. More than one listener can share a policy.

![The Phone listener uses the Home policy. The Laptop listener uses the Work policy.](assets/editor-listeners.png)

Choose **Edit** to change the name, port, protocol or policy.

![The listener dialog sets the LAN port and routing policy.](assets/editor-listener-dialog.png)

A phone can then use SOCKS5 at `192.168.88.1:2080` after RouterOS forwards that port to the container.

## Check a destination

On a listener row, enter a domain or IPv4 address and choose **Explain route**. The editor shows the matching path and highlights it in the topology.

![Explain route shows the matching path for example.ir in the offline editor.](assets/explain-route.gif)

In the router editor, Explain route asks Xray which path that listener would use. The offline editor can preview explicit rules. It warns when DNS or geo data can change the result. In this example clip, the offline preview follows the shared Iran Direct setting.

## Apply the draft

On the router editor, choose **Apply & restart**. The app checks the draft with Xray, starts the new process, and saves the setup. If startup fails, it tries the previous setup again.

Then test from a device that uses the listener. For SOCKS5:

```sh
curl --noproxy '' --proxy socks5h://192.168.88.1:2080 --max-time 25 -sS -o /dev/null -w '%{http_code}\n' https://www.gstatic.com/generate_204
```

## Settings and RouterOS commands

**Settings** holds the shared Direct and block rules, the Direct provider, the deployed router names, and setup export. Changing the router fields only changes the commands on the **RouterOS** tab. It does not change the router by itself.

![Settings shows shared traffic rules and the deployed router parameters.](assets/editor-settings.png)

![The RouterOS tab shows install, run and rule commands for the deployed names.](assets/editor-routeros.png)

Keep exported setup files private. They contain profile credentials.
