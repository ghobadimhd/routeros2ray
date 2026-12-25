"""Create the Docker archive for RouterOS and a ZIP for WinBox users."""
import hashlib
import io
import json
import sys
import tarfile
import zipfile
from pathlib import Path

from assets import verify


def digest(data):
    return hashlib.sha256(data).hexdigest()


def encode(obj):
    return json.dumps(obj, separators=(",", ":"), sort_keys=True).encode()


def add(tar, name, data, mode=0o644):
    header = tarfile.TarInfo(name)
    header.size = len(data)
    header.mode = mode
    tar.addfile(header, io.BytesIO(data))


def image(target, app, release, geo):
    verify("arm64", release)
    buffer = io.BytesIO()
    with zipfile.ZipFile(release) as core, tarfile.open(fileobj=buffer, mode="w") as layer:
        add(layer, "routeros2ray", app.read_bytes(), 0o755)
        add(layer, "xray", core.read("xray"), 0o755)
        add(layer, "LICENSE.xray", core.read("LICENSE"))
        for name in ("geoip.dat", "geosite.dat"):
            add(layer, name, (geo / name).read_bytes())
    layer = buffer.getvalue()
    config = encode({
        "architecture": "arm64", "os": "linux",
        "config": {"Entrypoint": ["/routeros2ray"], "Env": [
            "GOMEMLIMIT=96MiB", "GOMAXPROCS=2", "XRAY_LOCATION_ASSET=/"],
            "ExposedPorts": {"8090/tcp": {}}},
        "rootfs": {"type": "layers", "diff_ids": ["sha256:" + digest(layer)]},
        "history": [{"created_by": "RouterOS2Ray"}],
    })
    meta = digest(config) + ".json"
    layer_path = digest(layer) + "/layer.tar"
    version = (Path(__file__).resolve().parent.parent / "VERSION").read_text().strip()
    manifest = [{"Config": meta, "RepoTags": ["routeros2ray:" + version], "Layers": [layer_path]}]
    with tarfile.open(target, mode="w") as archive:
        add(archive, meta, config)
        add(archive, layer_path, layer)
        add(archive, "manifest.json", encode(manifest))


def bundle(target, *files):
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
        for path in files:
            archive.write(path, path.as_posix() if path.parts[0] == "docs" else path.name)
    with zipfile.ZipFile(target) as archive:
        if archive.testzip() is not None:
            raise SystemExit("Failed to verify ZIP")


if __name__ == "__main__":
    action, *args = sys.argv[1:]
    {"image": image, "bundle": bundle}[action](*map(Path, args))
