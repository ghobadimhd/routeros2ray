# RouterOS2Ray

RouterOS2Ray runs Xray and a small web app in one MikroTik container. You can choose a different VPN server and internet connection for each LAN port.

**Start here**

- [Install on MikroTik](docs/SETUP.md) — WinBox steps, checks and rollback.
- [RouterOS commands explained](docs/ROUTEROS.md) — what each rule does, with a traffic diagram.
- [How the app works](docs/IMPLEMENTATION.md) — how a profile becomes an Xray connection.
- [Build and test](docs/BUILD.md) — tools, downloads and build options.

## Build everything

On Linux x86-64, install Go 1.22 or later, Node.js 18 or later, Python 3.9 or later, GNU Make, curl and Graphviz. Run this from the project directory:

```sh
make
```

The first build downloads public Xray and routing files. The build checks their SHA-256 values and keeps them in `.cache/`. Open `dist/index.html` for the offline editor. Extract `dist/routeros2ray-arm64.zip` for the router installation.

## Use the app

1. Open the router editor at http://172.31.208.2:8090/ from the allowed LAN computer.
2. Choose **Add provider** under **Connection paths** and follow its **Router commands**.
3. Select **Import profiles** and paste a share link, or use **Add profile**. You can also import supported Xray JSON.
4. Assign one or more providers to each profile. Create a routing policy with a default profile. Add a LAN listener, for example SOCKS5 on port 2080, and choose its policy.
5. Check the **Network topology** diagram. Use **Trace** to follow just one port or provider.
6. Press **Apply & restart**. Check your connection using the test in the setup guide.

There are no preset providers, profiles, or listeners. Each provider card has commands, edit, and remove controls. Select multiple providers on a profile to share new VPN connections across those links. RouterOS changes are manual.

Use **Add rule** on a policy to send matching domains or IPv4 ranges to a different profile or directly to the internet. See the [listener routing example](docs/SETUP.md#send-one-listener-to-more-than-one-profile).

The offline editor exports a setup file for the router editor. Keep that file private because it contains your credentials. The build does not use personal profiles.
