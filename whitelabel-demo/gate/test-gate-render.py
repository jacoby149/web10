#!/usr/bin/env python3
"""Offline tests for the parameterized per-deployment demo gate (multi-demo R630)."""

from __future__ import annotations

import importlib.machinery
import importlib.util
import tempfile
import unittest
from pathlib import Path

SCRIPT_PATH = Path(__file__).resolve().parent / "init-demo-gate.sh"
loader = importlib.machinery.SourceFileLoader("init_demo_gate", str(SCRIPT_PATH))
spec = importlib.util.spec_from_loader(loader.name, loader)
assert spec and spec.loader
mod = importlib.util.module_from_spec(spec)
loader.exec_module(mod)


class MultiDemoGateTests(unittest.TestCase):
    def test_two_deployments_are_fully_isolated(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            dir_a = mod.render_instance(
                stack="web10-torah-demo",
                domain="torah.web10.app",
                lan_ip="10.0.0.103",
                password_hash="$argon2id$v=19$m=65536,t=3,p=4$fake$hashA",
                out_root=root,
            )
            dir_b = mod.render_instance(
                stack="web10-acme-demo",
                domain="acme.web10.app",
                lan_ip="10.0.0.104",
                password_hash="$argon2id$v=19$m=65536,t=3,p=4$fake$hashB",
                out_root=root,
            )

            auth_a = (dir_a / "authelia-configuration.yml").read_text()
            auth_b = (dir_b / "authelia-configuration.yml").read_text()
            nginx_a = (dir_a / "nginx-demo-front.conf").read_text()
            nginx_b = (dir_b / "nginx-demo-front.conf").read_text()

            # No unrendered template placeholders left behind.
            for content in (auth_a, auth_b, nginx_a, nginx_b):
                self.assertNotIn("${STACK}", content)
                self.assertNotIn("${DEMO_DOMAIN}", content)
                self.assertNotIn("${GATE_COOKIE_NAME}", content)

            # Nginx runtime variables are preserved intact.
            for var in ("$http_origin", "$request_uri", "$http_host", "$gate_proto", "$gate_cors_origin"):
                self.assertIn(var, nginx_a)
                self.assertIn(var, nginx_b)

            # Each deployment has its own cookie name, domain, upstreams, and CORS origins.
            self.assertIn("domain: torah.web10.app", auth_a)
            self.assertIn("name: web10_gate_web10_torah_demo", auth_a)
            self.assertNotIn("acme.web10.app", auth_a)
            self.assertNotIn("acme.web10.app", nginx_a)
            self.assertIn("http://web10-torah-demo-api:80", nginx_a)
            self.assertIn('"https://torah.web10.app"', nginx_a)

            self.assertIn("domain: acme.web10.app", auth_b)
            self.assertIn("name: web10_gate_web10_acme_demo", auth_b)
            self.assertNotIn("torah.web10.app", auth_b)
            self.assertNotIn("torah.web10.app", nginx_b)
            self.assertIn("http://web10-acme-demo-api:80", nginx_b)
            self.assertIn('"https://acme.web10.app"', nginx_b)

            # Unique generated secrets per instance.
            self.assertNotEqual(
                (dir_a / "secrets" / "session_secret").read_text(),
                (dir_b / "secrets" / "session_secret").read_text(),
            )
            self.assertNotEqual(
                (dir_a / "users_database.yml").read_text(),
                (dir_b / "users_database.yml").read_text(),
            )

    def test_refuses_bare_apex_domain_and_public_ip_and_overwrite(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            with self.assertRaises(ValueError):
                mod.validate_domain("web10.app")
            with self.assertRaises(ValueError):
                mod.validate_domain("*.torah.web10.app")
            with self.assertRaises(ValueError):
                mod.validate_lan_ip("184.174.17.178")

            mod.render_instance(
                stack="web10-torah-demo",
                domain="torah.web10.app",
                lan_ip="10.0.0.103",
                password_hash="placeholder",
                out_root=root,
            )
            with self.assertRaises(FileExistsError):
                mod.render_instance(
                    stack="web10-torah-demo",
                    domain="torah.web10.app",
                    lan_ip="10.0.0.103",
                    password_hash="placeholder",
                    out_root=root,
                )


if __name__ == "__main__":
    unittest.main()
