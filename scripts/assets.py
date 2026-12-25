"""Fetch pinned Xray and routing data into the local build cache."""
import hashlib
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ASSETS = {
    "arm64": ("XTLS/Xray-core", "v26.12.22", "Xray-linux-arm64-v8a.zip",
              "8285bb6947cd549abdee391ec022860bdf1230a410b4fc57bd2ecbedbe9c4bd6"),
    "native": ("XTLS/Xray-core", "v26.12.22", "Xray-linux-64.zip",
               "70d9c5eaee8950b117c1a00ee118ae1e65d3bfd4217c7447a4b37b0cb9d7d34e"),
    "geoip": ("v2fly/geoip", "202612050636", "geoip.dat",
              "abfb82e23d03573848fd58c2504813a95ad409abec6e2b234f287a69bae54579"),
    "geosite": ("Chocolate4U/Iran-v2ray-rules", "202612241154", "geosite.dat",
                "1188679bddb1fdd65c684769669ae1673398408b8eb5a967909dc8c96b4b109c"),
}


def verify(kind, path):
    if hashlib.sha256(path.read_bytes()).hexdigest() != ASSETS[kind][3]:
        raise SystemExit(f"SHA-256 mismatch: {path}")


def fetch(kind, target):
    repo, version, name, _ = ASSETS[kind]
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
        path = Path(tmp) / name
        url = f"https://github.com/{repo}/releases/download/{version}/{name}"
        subprocess.run(["curl", "-fLsS", "--retry", "3", "--max-time", "180",
                        "-o", str(path), url], check=True)
        verify(kind, path)
        if kind == "native":
            with zipfile.ZipFile(path) as archive:
                path = Path(archive.extract("xray", tmp))
            path.chmod(0o755)
        path.replace(target)


if __name__ == "__main__":
    fetch(sys.argv[1], Path(sys.argv[2]))
