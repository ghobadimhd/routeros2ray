#!/usr/bin/env python3
import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

SPEC = importlib.util.spec_from_file_location("deploy", ROOT / "scripts" / "deploy.py")
deploy = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(deploy)


class DeployTest(unittest.TestCase):
    def params(self, **extra):
        args = deploy.parser().parse_args([])
        values = deploy.load_params(args)
        values.update(extra)
        deploy.validate(values)
        return values

    def test_defaults_and_phases(self):
        values = self.params()
        self.assertEqual(values["container_bridge"], "br-routeros2ray")
        self.assertEqual(values["disk"], "usb1-part1")
        version = (ROOT / "VERSION").read_text().strip()
        self.assertEqual(values["local_image"], "dist/" + version + "/routeros2ray-" + version + ".tar")
        self.assertEqual(values["editor_ip"], "172.31.208.2")
        args = deploy.parser().parse_args(["--phase", "rules", "--phase", "install"])
        self.assertEqual(deploy.selected_phases(args), ["install", "rules"])
        self.assertEqual(deploy.selected_phases(deploy.parser().parse_args(["--phase", "install", "run"])), ["install", "run"])
        self.assertEqual(deploy.selected_phases(deploy.parser().parse_args([])), ["install", "run", "rules"])
        run = deploy.run_commands(values)
        self.assertIn('key=ROUTEROS2RAY_BIND', run)
        self.assertIn('envlists="ROUTEROS2RAYENV"', run)
        self.assertNotIn('name=ROUTEROS2RAY_BIND', run)
        self.assertIn('($have . ",172.31.208.2/29")', run)
        self.assertIn('/file/remove [find where name="usb1-part1/routeros2ray-root"]', run)
        self.assertNotIn('layer-dir', run)
        self.assertNotIn('layerDir', deploy.ui_params(values))
        self.assertEqual(deploy.custom_layer_dir("root-dir=usb1-part1/routeros2ray-root layer-dir=usb1-part1/routeros2ray-layers mountlists=ROUTEROS2RAY"), "usb1-part1/routeros2ray-layers")
        self.assertEqual(deploy.custom_layer_dir('root-dir=usb1-part1/routeros2ray-root layer-dir="" mountlists=ROUTEROS2RAY'), "")
        self.assertEqual(deploy.custom_layer_dir("root-dir=usb1-part1/routeros2ray-root"), "")
        self.assertIn(':delay 2s', run)
        self.assertIn('/container/repull [find where name="routeros2ray"]', run)
        self.assertTrue(deploy.extracting("layers=*24,routeros2ray-root"))
        self.assertFalse(deploy.extracting("layers=abc/layer,routeros2ray-root"))
        self.assertTrue(deploy.needs_repull("start failed: layer /usb1-part1/routeros2ray-layers/x/layer missing, need repull"))
        rules = deploy.rules_commands(values)
        self.assertIn('/file/remove [find where name="before-routeros2ray-rules.backup"]', rules)
        self.assertIn('else={ /ip/firewall/nat/set', rules)
        self.assertIn(':while ([:len [/routing/rule/find where comment="RouterOS2Ray replies and direct traffic to LAN"]] > 1)', rules)

    def test_commands_follow_parameters(self):
        values = self.params(container_bridge="br-proxy", lan_bridge="lan", lan_cidr="10.10.10.0/24", lan_address="10.10.10.1", admin_ip="10.10.10.20", container_cidr="10.20.30.0/29", container_gateway="10.20.30.1", editor_ip="10.20.30.2", disk="disk1", veth="veth-proxy")
        values = deploy.load_params(deploy.parser().parse_args([
            "--container-bridge", "br-proxy", "--lan-bridge", "lan", "--lan-cidr", "10.10.10.0/24",
            "--lan-address", "10.10.10.1", "--admin-ip", "10.10.10.20", "--container-cidr", "10.20.30.0/29",
            "--container-gateway", "10.20.30.1", "--editor-ip", "10.20.30.2", "--disk", "disk1", "--veth", "veth-proxy",
        ]))
        run = deploy.run_commands(values)
        rules = deploy.rules_commands(values)
        self.assertIn('name="br-proxy"', run)
        self.assertIn("10.20.30.2/29", run)
        self.assertIn("disk1/routeros2ray-root", run)
        self.assertIn("in-interface=\"br-proxy\"", rules)
        self.assertIn("dst-address=10.10.10.1", rules)
        self.assertIn("to-addresses=10.20.30.2", rules)
        self.assertNotIn("192.168.88.1", rules)
        self.assertIn("before-routeros2ray-rules", rules)

    def test_dry_run_does_not_need_password(self):
        self.assertEqual(deploy.main(["--phase", "rules"]), 0)


if __name__ == "__main__":
    unittest.main()
