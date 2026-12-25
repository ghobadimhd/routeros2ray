#!/usr/bin/env python3
"""Deploy RouterOS2Ray to a MikroTik router.

The script prints commands by default. Pass --apply to run a phase on the
router over the RouterOS REST API. It does not use SSH, SCP or SFTP.
"""

from __future__ import annotations

import argparse
import base64
import ipaddress
import json
import os
import re
import socket
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PHASES = ("install", "run", "rules")
ROOT = Path(__file__).resolve().parent.parent


def app_version():
    return (ROOT / "VERSION").read_text().strip()


def defaults():
    return {
        "router": "192.168.88.1",
        "router_port": 80,
        "user": "admin",
        "lan_bridge": "bridge",
        "lan_cidr": "192.168.88.0/24",
        "lan_address": "192.168.88.1",
        "admin_ip": "192.168.88.102",
        "container_bridge": "br-routeros2ray",
        "veth": "veth-routeros2ray",
        "container_cidr": "172.31.208.0/29",
        "container_gateway": "172.31.208.1",
        "editor_ip": "172.31.208.2",
        "disk": "usb1-part1",
        "root_dir": "usb1-part1/routeros2ray-root",
        "config_dir": "usb1-part1/routeros2ray-config",
        "image": "usb1-part1/routeros2ray.tar",
        "local_image": f"dist/{app_version()}/routeros2ray-{app_version()}.tar",
        "container": "routeros2ray",
        "mount_list": "ROUTEROS2RAY",
        "memory": 268435456,
        "ui_port": 8090,
        "listen_from": 2080,
        "listen_to": 2095,
        "http_bind": "",
        "http_port": 8765,
    }


def parser():
    d = defaults()
    p = argparse.ArgumentParser(description="Deploy RouterOS2Ray with selectable phases.")
    p.add_argument("--params", help="JSON file with deploy parameters")
    p.add_argument("--write-params", help="Write the resolved parameters to this JSON file")
    p.add_argument("--phase", nargs="+", action="extend", choices=[*PHASES, "all"], help="One or more phases: install, run, rules. Example: --phase install run. Default: all")
    p.add_argument("--apply", action="store_true", help="Run the selected phases on the router. Without this flag the script only prints commands.")
    p.add_argument("--password", default=os.environ.get("ROUTEROS_PASSWORD", ""), help="Router password. Prefer ROUTEROS_PASSWORD.")
    p.add_argument("--skip-copy", action="store_true", help="During install, create directories but do not copy the image.")
    p.add_argument("--force-copy", action="store_true", help="Copy the image again even if it is already on the router.")
    for key, value in d.items():
        flag = "--" + key.replace("_", "-")
        kind = type(value)
        p.add_argument(flag, default=None, type=kind if kind is not str else str, help=f"Default: {value if value != '' else 'auto'}")
    return p


def load_params(args):
    values = defaults()
    if args.params:
        values.update(json.loads(Path(args.params).read_text()))
    for key in defaults():
        current = getattr(args, key)
        if current is not None:
            values[key] = current
    disk = values["disk"]
    if values["root_dir"] == defaults()["root_dir"] or not values["root_dir"]:
        values["root_dir"] = f"{disk}/routeros2ray-root"
    if values["config_dir"] == defaults()["config_dir"] or not values["config_dir"]:
        values["config_dir"] = f"{disk}/routeros2ray-config"
    if values["image"] == defaults()["image"] or not values["image"]:
        values["image"] = f"{disk}/routeros2ray.tar"
    net = ipaddress.ip_network(values["container_cidr"], strict=False)
    hosts = [str(h) for h in net.hosts()]
    if values["container_gateway"] == defaults()["container_gateway"] and values["container_cidr"] != defaults()["container_cidr"]:
        values["container_gateway"] = hosts[0]
    if values["editor_ip"] == defaults()["editor_ip"] and values["container_cidr"] != defaults()["container_cidr"]:
        values["editor_ip"] = hosts[1]
    return values


def validate(p):
    lan = ipaddress.ip_network(p["lan_cidr"], strict=False)
    container = ipaddress.ip_network(p["container_cidr"], strict=False)
    if lan.overlaps(container):
        raise SystemExit("LAN and container subnets must not overlap")
    if ipaddress.ip_address(p["lan_address"]) not in lan or ipaddress.ip_address(p["admin_ip"]) not in lan:
        raise SystemExit("LAN address and admin IP must be inside the LAN subnet")
    hosts = list(container.hosts())
    if ipaddress.ip_address(p["container_gateway"]) not in hosts or ipaddress.ip_address(p["editor_ip"]) not in hosts:
        raise SystemExit("Container gateway and editor IP must be usable addresses in the container subnet")
    if p["container_gateway"] == p["editor_ip"]:
        raise SystemExit("Container gateway and editor IP must be different")
    if p["listen_from"] > p["listen_to"]:
        raise SystemExit("Listener port range is reversed")


def prefix_len(p):
    return ipaddress.ip_network(p["container_cidr"], strict=False).prefixlen


def add_if_missing(menu, where, add):
    return f':if ([:len [{menu}/find where {where}]] = 0) do={{ {add} }}'


def keep_one(menu, where):
    return f':while ([:len [{menu}/find where {where}]] > 1) do={{ {menu}/remove [:pick [{menu}/find where {where}] 1] }}'


def ensure(menu, where, add, set_fields):
    return (
        f'{keep_one(menu, where)}; '
        f':if ([:len [{menu}/find where {where}]] = 0) do={{ {add} }} else={{ {menu}/set [{menu}/find where {where}] {set_fields} }}'
    )


def backup_commands(name):
    return [
        f':if ([:len [/file/find where name="{name}.backup"]] > 0) do={{ /file/remove [find where name="{name}.backup"] }}',
        f'/system/backup/save name={name} dont-encrypt=yes',
    ]


def install_commands(p):
    return "\n".join([
        "# Install phase: create directories. Copy the image with this script or WinBox.",
        f'/file/print where name="{p["disk"]}"',
        add_if_missing("/file", f'name="{p["config_dir"]}"', f'/file/add name="{p["config_dir"]}" type=directory'),
        f'# Upload the local image to {p["image"]} if it is missing.',
        f'/file/print detail where name="{p["image"]}"',
    ])


def run_commands(p):
    bits = prefix_len(p)
    env = p["mount_list"] + "ENV"
    editor = f'{p["editor_ip"]}/{bits}'
    return "\n".join([
        "# Run phase: create or reuse the private bridge, VETH and container, then start it if needed.",
        add_if_missing("/interface/bridge", f'name="{p["container_bridge"]}"', f'/interface/bridge/add name="{p["container_bridge"]}" protocol-mode=none comment="RouterOS2Ray private container bridge"'),
        add_if_missing("/interface/veth", f'name="{p["veth"]}"', f'/interface/veth/add name="{p["veth"]}" address={editor} gateway={p["container_gateway"]} dhcp=no'),
        f':do {{ :local have [/interface/veth/get [find where name="{p["veth"]}"] address]; :if ([:typeof $have] = "nothing") do={{ :set have "" }}; :if ([:find $have "{editor}"] = nil) do={{ :if ($have = "") do={{ /interface/veth/set [find where name="{p["veth"]}"] address={editor} gateway={p["container_gateway"]} }} else={{ /interface/veth/set [find where name="{p["veth"]}"] address=($have . ",{editor}") gateway={p["container_gateway"]} }} }} }}',
        add_if_missing("/interface/bridge/port", f'bridge="{p["container_bridge"]}" and interface="{p["veth"]}"', f'/interface/bridge/port/add bridge="{p["container_bridge"]}" interface="{p["veth"]}" comment="RouterOS2Ray container port"'),
        ensure("/ip/address", f'interface="{p["container_bridge"]}" and comment="RouterOS2Ray container gateway"', f'/ip/address/add address={p["container_gateway"]}/{bits} interface="{p["container_bridge"]}" comment="RouterOS2Ray container gateway"', f'address={p["container_gateway"]}/{bits} interface="{p["container_bridge"]}"'),
        ensure("/container/mounts", f'list="{p["mount_list"]}"', f'/container/mounts/add list="{p["mount_list"]}" src="{p["config_dir"]}" dst=/config mode=rw', f'src="{p["config_dir"]}" dst=/config'),
        ensure("/container/envs", f'list="{env}" and key="ROUTEROS2RAY_BIND"', f'/container/envs/add list="{env}" key=ROUTEROS2RAY_BIND value={p["editor_ip"]}', f'value={p["editor_ip"]}'),
        ensure("/container/envs", f'list="{env}" and key="ROUTEROS2RAY_LISTEN"', f'/container/envs/add list="{env}" key=ROUTEROS2RAY_LISTEN value={p["editor_ip"]}:{p["ui_port"]}', f'value={p["editor_ip"]}:{p["ui_port"]}'),
        f':if (([:len [/container/find where name="{p["container"]}"]] = 0) and ([:len [/file/find where name="{p["root_dir"]}"]] > 0)) do={{ /file/remove [find where name="{p["root_dir"]}"] }}',
        add_if_missing("/container", f'name="{p["container"]}"', f'/container/add name="{p["container"]}" file="{p["image"]}" interface="{p["veth"]}" root-dir="{p["root_dir"]}" mountlists="{p["mount_list"]}" envlists="{env}" memory-max={p["memory"]} start-on-boot=no logging=yes'),
        f'/container/set [find where name="{p["container"]}"] interface="{p["veth"]}" mountlists="{p["mount_list"]}" envlists="{env}" memory-max={p["memory"]} logging=yes',
        f'/container/print detail where name="{p["container"]}"',
        f':if ([:len [/container/find where name="{p["container"]}"]] = 0) do={{ :error "Container was not created" }}',
        "# Wait until image extraction finishes before starting.",
        ":delay 2s",
        ':local waited 0',
        f':while ($waited < 90) do={{ :local status [/container/get [find where name="{p["container"]}"] status]; :if (([:typeof $status] != "nothing") and (([:find $status "extract"] != nil) or ([:find $status "download"] != nil))) do={{ :delay 2s; :set waited ($waited + 1) }} else={{ :set waited 90 }} }}',
        f':if ([:len [/container/find where name="{p["container"]}" and running]] = 0) do={{ /container/start [find where name="{p["container"]}"] }}',
        "# If the log says the layer is missing, extract the image again, wait until stopped, then start.",
        f'# /container/repull [find where name="{p["container"]}"] file="{p["image"]}"',
        f'/container/print detail where name="{p["container"]}"',
    ])


def rules_commands(p):
    ports = f'{p["listen_from"]}-{p["listen_to"]}'
    lan_rule = f'interface="{p["container_bridge"]}" dst-address={p["lan_cidr"]} action=lookup-only-in-table table=main'
    return "\n".join([
        "# Configure rules phase: this is the most critical step. Save a backup first.",
        *backup_commands("before-routeros2ray-rules"),
        ':if ([:len [/ip/firewall/filter find where chain=forward and action=jump and jump-target=home-input]] != 1) do={ :error "Expected one home-input forward jump" }',
        ':if ([:len [/ip/firewall/nat find where chain=srcnat and action=masquerade and comment="defconf: masquerade"]] != 1) do={ :error "Expected one existing masquerade rule" }',
        ensure("/routing/rule", 'comment="RouterOS2Ray replies and direct traffic to LAN"', f'/routing/rule/add {lan_rule} comment="RouterOS2Ray replies and direct traffic to LAN"', lan_rule + " disabled=no"),
        ensure("/ip/firewall/filter", 'comment="RouterOS2Ray drop invalid"', '/ip/firewall/filter/add chain=routeros2ray-forward action=drop connection-state=invalid comment="RouterOS2Ray drop invalid"', 'chain=routeros2ray-forward action=drop connection-state=invalid disabled=no'),
        ensure("/ip/firewall/filter", 'comment="RouterOS2Ray established before FastTrack"', '/ip/firewall/filter/add chain=routeros2ray-forward action=accept connection-state=established,related comment="RouterOS2Ray established before FastTrack"', 'chain=routeros2ray-forward action=accept connection-state=established,related disabled=no'),
        ensure("/ip/firewall/filter", 'comment="RouterOS2Ray direct LAN destinations"', f'/ip/firewall/filter/add chain=routeros2ray-forward action=accept in-interface="{p["container_bridge"]}" out-interface="{p["lan_bridge"]}" src-address={p["editor_ip"]} dst-address={p["lan_cidr"]} comment="RouterOS2Ray direct LAN destinations"', f'chain=routeros2ray-forward action=accept in-interface="{p["container_bridge"]}" out-interface="{p["lan_bridge"]}" src-address={p["editor_ip"]} dst-address={p["lan_cidr"]} disabled=no'),
        ensure("/ip/firewall/filter", 'comment="RouterOS2Ray drop other container forwarding"', '/ip/firewall/filter/add chain=routeros2ray-forward action=drop comment="RouterOS2Ray drop other container forwarding"', 'chain=routeros2ray-forward action=drop disabled=no'),
        ensure("/ip/firewall/filter", 'comment="RouterOS2Ray jump from container"', f'/ip/firewall/filter/add chain=forward in-interface="{p["container_bridge"]}" action=jump jump-target=routeros2ray-forward place-before=[find where chain=forward and action=jump and jump-target=home-input] comment="RouterOS2Ray jump from container"', f'chain=forward in-interface="{p["container_bridge"]}" action=jump jump-target=routeros2ray-forward disabled=no'),
        ensure("/ip/firewall/filter", 'comment="RouterOS2Ray jump to container"', f'/ip/firewall/filter/add chain=forward out-interface="{p["container_bridge"]}" action=jump jump-target=routeros2ray-forward place-before=[find where chain=forward and action=jump and jump-target=home-input] comment="RouterOS2Ray jump to container"', f'chain=forward out-interface="{p["container_bridge"]}" action=jump jump-target=routeros2ray-forward disabled=no'),
        ensure("/ip/firewall/filter", 'comment="RouterOS2Ray block router access"', f'/ip/firewall/filter/add chain=input action=drop in-interface="{p["container_bridge"]}" place-before=[find where chain=input and action=jump and jump-target=home-input] comment="RouterOS2Ray block router access"', f'chain=input action=drop in-interface="{p["container_bridge"]}" disabled=no'),
        ensure("/ip/firewall/filter", 'comment="RouterOS2Ray UI admin"', f'/ip/firewall/filter/add chain=routeros2ray-forward action=accept in-interface="{p["lan_bridge"]}" out-interface="{p["container_bridge"]}" src-address={p["admin_ip"]} dst-address={p["editor_ip"]} protocol=tcp dst-port={p["ui_port"]} connection-state=new,established place-before=[find where comment="RouterOS2Ray established before FastTrack"] comment="RouterOS2Ray UI admin"', f'chain=routeros2ray-forward action=accept in-interface="{p["lan_bridge"]}" out-interface="{p["container_bridge"]}" src-address={p["admin_ip"]} dst-address={p["editor_ip"]} protocol=tcp dst-port={p["ui_port"]} connection-state=new,established disabled=no'),
        ensure("/ip/firewall/filter", 'comment="RouterOS2Ray UI deny"', f'/ip/firewall/filter/add chain=routeros2ray-forward action=drop in-interface="{p["lan_bridge"]}" out-interface="{p["container_bridge"]}" dst-address={p["editor_ip"]} protocol=tcp dst-port={p["ui_port"]} place-before=[find where comment="RouterOS2Ray established before FastTrack"] comment="RouterOS2Ray UI deny"', f'chain=routeros2ray-forward action=drop in-interface="{p["lan_bridge"]}" out-interface="{p["container_bridge"]}" dst-address={p["editor_ip"]} protocol=tcp dst-port={p["ui_port"]} disabled=no'),
        ensure("/ip/firewall/filter", 'comment="RouterOS2Ray TCP listeners"', f'/ip/firewall/filter/add chain=routeros2ray-forward action=accept in-interface="{p["lan_bridge"]}" out-interface="{p["container_bridge"]}" src-address={p["lan_cidr"]} dst-address={p["editor_ip"]} protocol=tcp dst-port={ports} connection-nat-state=dstnat place-before=[find where comment="RouterOS2Ray drop other container forwarding"] comment="RouterOS2Ray TCP listeners"', f'chain=routeros2ray-forward action=accept in-interface="{p["lan_bridge"]}" out-interface="{p["container_bridge"]}" src-address={p["lan_cidr"]} dst-address={p["editor_ip"]} protocol=tcp dst-port={ports} connection-nat-state=dstnat disabled=no'),
        ensure("/ip/firewall/filter", 'comment="RouterOS2Ray UDP listeners"', f'/ip/firewall/filter/add chain=routeros2ray-forward action=accept in-interface="{p["lan_bridge"]}" out-interface="{p["container_bridge"]}" src-address={p["lan_cidr"]} dst-address={p["editor_ip"]} protocol=udp dst-port={ports} connection-nat-state=dstnat place-before=[find where comment="RouterOS2Ray drop other container forwarding"] comment="RouterOS2Ray UDP listeners"', f'chain=routeros2ray-forward action=accept in-interface="{p["lan_bridge"]}" out-interface="{p["container_bridge"]}" src-address={p["lan_cidr"]} dst-address={p["editor_ip"]} protocol=udp dst-port={ports} connection-nat-state=dstnat disabled=no'),
        ensure("/ip/firewall/nat", 'comment="RouterOS2Ray TCP listeners"', f'/ip/firewall/nat/add chain=dstnat action=dst-nat in-interface="{p["lan_bridge"]}" src-address={p["lan_cidr"]} dst-address={p["lan_address"]} protocol=tcp dst-port={ports} to-addresses={p["editor_ip"]} comment="RouterOS2Ray TCP listeners"', f'chain=dstnat action=dst-nat in-interface="{p["lan_bridge"]}" src-address={p["lan_cidr"]} dst-address={p["lan_address"]} protocol=tcp dst-port={ports} to-addresses={p["editor_ip"]} disabled=no'),
        ensure("/ip/firewall/nat", 'comment="RouterOS2Ray UDP listeners"', f'/ip/firewall/nat/add chain=dstnat action=dst-nat in-interface="{p["lan_bridge"]}" src-address={p["lan_cidr"]} dst-address={p["lan_address"]} protocol=udp dst-port={ports} to-addresses={p["editor_ip"]} comment="RouterOS2Ray UDP listeners"', f'chain=dstnat action=dst-nat in-interface="{p["lan_bridge"]}" src-address={p["lan_cidr"]} dst-address={p["lan_address"]} protocol=udp dst-port={ports} to-addresses={p["editor_ip"]} disabled=no'),
        "# Check the shared chain, jumps and listener forwarding before leaving Safe Mode.",
        "/ip/firewall/filter/print detail where chain=routeros2ray-forward",
        "/ip/firewall/filter/print detail where jump-target=routeros2ray-forward",
        '/ip/firewall/nat/print detail where comment~"RouterOS2Ray"',
        f'/routing/rule/print detail where interface="{p["container_bridge"]}"',
    ])


COMMANDS = {"install": install_commands, "run": run_commands, "rules": rules_commands}


def selected_phases(args):
    phases = args.phase or ["all"]
    if "all" in phases:
        return list(PHASES)
    out = []
    for phase in PHASES:
        if phase in phases and phase not in out:
            out.append(phase)
    return out


class Rest:
    def __init__(self, params, password):
        self.base = f'http://{params["router"]}:{params["router_port"]}/rest'
        token = base64.b64encode(f'{params["user"]}:{password}'.encode()).decode()
        self.headers = {"Authorization": "Basic " + token, "Content-Type": "application/json"}

    def call(self, path, payload=None, method=None, timeout=60):
        data = None if payload is None else json.dumps(payload).encode()
        req = urllib.request.Request(self.base + path, data=data, headers=self.headers, method=method or ("POST" if payload is not None else "GET"))
        try:
            with urllib.request.urlopen(req, timeout=timeout) as res:
                raw = res.read().decode()
        except urllib.error.HTTPError as err:
            raise SystemExit(f"Router REST error {err.code} on {path}: {err.read().decode()[:400]}") from err
        except urllib.error.URLError as err:
            raise SystemExit(f"Cannot reach the router REST API: {err.reason}") from err
        if not raw:
            return None
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return raw

    def execute(self, script, timeout=60):
        # as-string waits for the script. Without it RouterOS returns a job ID
        # immediately and a later script error is easy to miss.
        result = self.call("/execute", {"script": script, "as-string": ""}, timeout=timeout)
        if isinstance(result, dict):
            text = str(result.get("ret") or result.get("detail") or result.get("message") or result)
            if result.get("error") or result.get("message") == "failure":
                raise SystemExit(f"Router rejected a command: {text[:400]}")
        else:
            text = "" if result is None else str(result)
        lowered = text.lower()
        if any(token in lowered for token in ("failure:", "script error", "bad parameter", "syntax error", "expected end", "input does not match")):
            raise SystemExit(f"Router rejected a command: {text[:400]}")
        return text


def local_ip(router):
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect((router, 80))
        return sock.getsockname()[0]
    finally:
        sock.close()


def serve_image(path, bind, port):
    directory = str(path.parent)

    class Handler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=directory, **kwargs)

        def log_message(self, format, *args):
            return

    server = ThreadingHTTPServer((bind, port), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server


def image_present(rest, params):
    listing = rest.execute(f'/file/print detail where name="{params["image"]}"')
    return params["image"] in listing or Path(params["image"]).name in listing


def copy_image(rest, params, force=False):
    if not force and image_present(rest, params):
        print(f"Image already present at {params['image']}")
        return
    image = Path(params["local_image"])
    if not image.is_file():
        raise SystemExit(f"Local image not found: {image}")
    bind = params["http_bind"] or local_ip(params["router"])
    server = serve_image(image, bind, params["http_port"])
    try:
        url = f'http://{bind}:{params["http_port"]}/{image.name}'
        print(f"Fetching {url} to {params['image']}")
        rest.execute(f'/tool/fetch url="{url}" dst-path="{params["image"]}" mode=http', timeout=180)
        deadline = time.time() + 60
        while time.time() < deadline:
            if image_present(rest, params):
                print(f"Image is present at {params['image']}")
                return
            time.sleep(2)
        raise SystemExit(f"Image did not appear at {params['image']}")
    finally:
        server.shutdown()


def command_lines(script):
    for raw in script.splitlines():
        line = raw.strip()
        if line and not line.startswith("#"):
            yield line


def extracting(detail):
    lowered = detail.lower().replace(" ", "")
    return "extract" in lowered or "download" in lowered or "layers=*" in lowered


def wait_for_extract(rest, params):
    name = params["container"]
    deadline = time.time() + 180
    saw_extract = False
    started = time.time()
    while time.time() < deadline:
        detail = rest.execute(f'/container/print detail where name="{name}"')
        if name not in detail:
            raise SystemExit("Container was not created")
        if extracting(detail):
            saw_extract = True
            time.sleep(2)
            continue
        # Extraction can start a moment after /container/add.
        if not saw_extract and time.time() - started < 6:
            time.sleep(1)
            continue
        return detail
    raise SystemExit("Container extraction did not finish")


def container_running(rest, params):
    running = rest.execute(f':put [:len [/container/find where name="{params["container"]}" and running]]').strip()
    return running == "1"


def wait_for_running(rest, params, timeout=60):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if container_running(rest, params):
            return True
        time.sleep(2)
    return container_running(rest, params)


def needs_repull(detail):
    lowered = detail.lower()
    return "need repull" in lowered or ("layer" in lowered and "missing" in lowered)


def custom_layer_dir(detail):
    match = re.search(r'layer-dir="?([^\s"]+)', detail)
    return match.group(1) if match else ""


def ensure_running(rest, params):
    detail = wait_for_extract(rest, params)
    if container_running(rest, params):
        return detail
    rest.execute(f'/container/start [find where name="{params["container"]}"]')
    if wait_for_running(rest, params):
        return rest.execute(f'/container/print detail where name="{params["container"]}"')
    detail = rest.execute(f'/container/print detail where name="{params["container"]}"')
    logs = rest.execute('/log/print where topics~"container"')
    recent = "\n".join(logs.splitlines()[-15:])
    if needs_repull(detail) or needs_repull(recent):
        print("Container layer is missing. Extracting the image again.")
        rest.execute(f'/container/repull [find where name="{params["container"]}"] file="{params["image"]}"', timeout=180)
        wait_for_extract(rest, params)
        if not container_running(rest, params):
            rest.execute(f'/container/start [find where name="{params["container"]}"]')
        if wait_for_running(rest, params):
            return rest.execute(f'/container/print detail where name="{params["container"]}"')
        detail = rest.execute(f'/container/print detail where name="{params["container"]}"')
    raise SystemExit("Container is not running. Check /container/print and the router log.\n" + detail)


def save_backup(rest, name):
    for line in backup_commands(name):
        rest.execute(line, timeout=120)


def apply_phase(rest, params, phase, skip_copy, force_copy=False):
    print(f"Applying {phase}")
    if phase == "rules":
        save_backup(rest, "before-routeros2ray-rules")
    for line in command_lines(COMMANDS[phase](params)):
        # Each REST execute is a new script, so locals from :local/:while would be lost.
        if line.startswith(":delay ") or line.startswith(":local waited") or line.startswith(":while ($waited"):
            continue
        if phase == "rules" and ("before-routeros2ray-rules" in line):
            continue
        if phase == "run" and "/container/start" in line:
            continue
        timeout = 180 if "/container/add" in line else 60
        output = rest.execute(line, timeout=timeout)
        if output.strip():
            print(output.rstrip())
    if phase == "install" and not skip_copy:
        copy_image(rest, params, force=force_copy)
    if phase == "run":
        detail = ensure_running(rest, params)
        print(detail.rstrip())
        if custom_layer_dir(detail):
            print(f"Warning: this container uses layer-dir={custom_layer_dir(detail)}. RouterOS may lose its files before the next start. See 'Remove an old layer directory' in docs/SETUP.md.")


def ui_params(params):
    mapping = {
        "lanBridge": "lan_bridge",
        "lanCIDR": "lan_cidr",
        "lanAddress": "lan_address",
        "adminIP": "admin_ip",
        "containerBridge": "container_bridge",
        "veth": "veth",
        "containerCIDR": "container_cidr",
        "containerGateway": "container_gateway",
        "editorIP": "editor_ip",
        "disk": "disk",
        "rootDir": "root_dir",
        "configDir": "config_dir",
        "image": "image",
        "container": "container",
        "mountList": "mount_list",
        "memory": "memory",
        "uiPort": "ui_port",
        "listenFrom": "listen_from",
        "listenTo": "listen_to",
    }
    return {key: params[src] for key, src in mapping.items()}


def main(argv=None):
    args = parser().parse_args(argv)
    params = load_params(args)
    validate(params)
    phases = selected_phases(args)
    if args.write_params:
        Path(args.write_params).write_text(json.dumps({"deploy": params, "router": ui_params(params)}, indent=2) + "\n")
    print("# Deploy parameters")
    print(json.dumps(ui_params(params), indent=2))
    for phase in phases:
        print(f"\n# Phase: {phase}")
        print(COMMANDS[phase](params))
    if not args.apply:
        print("\n# Dry run only. Re-run with --apply to change the router.")
        return 0
    if not args.password:
        raise SystemExit("Set ROUTEROS_PASSWORD or --password before --apply")
    rest = Rest(params, args.password)
    rest.call("/system/resource")
    save_backup(rest, "before-routeros2ray-deploy")
    for phase in phases:
        apply_phase(rest, params, phase, args.skip_copy, args.force_copy)
    print("Selected phases finished. Test the editor and a listener before relying on the new rules.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
