# RouterOS2Ray

RouterOS2Ray runs Xray and a small web app in one MikroTik container. You can choose a different VPN server and internet connection for each LAN port.

**Start here**

- [Install on MikroTik](docs/SETUP.md) — deploy script, WinBox steps, checks and rollback.
- [RouterOS commands explained](docs/ROUTEROS.md) — what each rule does, with a traffic diagram.
- [How the app works](docs/IMPLEMENTATION.md) — how a profile becomes an Xray connection.
- [Build and test](docs/BUILD.md) — tools, downloads and build options.

## Build everything

On Linux x86-64, install Go 1.22 or later, Node.js 18 or later, Python 3.9 or later, GNU Make, curl and Graphviz. Run this from the project directory:

```sh
make
```

The first build downloads public Xray and routing files. The build checks their SHA-256 values and keeps them in `.cache/`. Open `dist/VERSION/index-VERSION.html` for the offline editor, using the version in the `VERSION` file. Extract `dist/VERSION/routeros2ray-arm64-VERSION.zip` for the router installation. The image inside is `lte-studio-v2-VERSION.tar`. Copy it to the router as `lte-studio-v2.tar`, or let the deploy script do that.

## Use the app

1. Open the router editor at http://172.31.208.2:8090/ from the allowed LAN computer.
2. Choose **Add provider** under **Providers** and follow its **Router commands**.
3. Select **Import profiles** and paste a share link, or use **Add profile**. You can also import supported Xray JSON.
4. Assign one or more providers to each profile. Create a routing policy with a default profile. Add a LAN listener, for example SOCKS5 on port 2080, and choose its policy.
5. Check the **Route topology** diagram on any tab. Use **Trace** to filter the diagram. Click a listener, policy, profile, or provider in the diagram to open its settings.
6. Press **Apply & restart**. Check your connection using the test in the setup guide.

There are no preset providers, profiles, or listeners. Each provider row has commands, edit, and remove controls. Each listener row has a destination box, **Explain route**, **Edit**, and **Remove**. Select multiple providers on a profile to share new VPN connections across those links. Use **Test route** on a profile to check its providers. Use **Speed test** next to it to measure download speed through that profile. Use **Speed test** on a provider, or on the provider in the diagram, to measure raw speed without a profile. The provider card shows the route test with its profile name, the direct speed, and the profile speed. **Explain route** shows the matching path and highlights it in the topology. RouterOS changes are manual.

The offline editor exports and restores a setup file from **Settings**. Keep that file private because it contains your credentials.

Use **Add rule** on a policy to send matching domains or IPv4 ranges to a different profile or directly to the internet. See the [listener routing example](docs/SETUP.md#send-one-listener-to-more-than-one-profile).

The build does not use personal profiles.
