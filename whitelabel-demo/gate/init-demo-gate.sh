#!/usr/bin/env python3
"""Initialize an isolated per-deployment password gate instance (DEMO2 / R630).

Creates `instances/<stack>/` (gitignored) with unique secrets, cookie name,
cookie domain, Authelia config, rendered nginx front config, and `.env` so
multiple concurrent business demos never share credentials or sessions.

Passwords are read interactively (hidden prompt) or from stdin — never via CLI
arguments — and no secret, password, or hash is ever printed.
"""

from __future__ import annotations

import argparse
import getpass
import ipaddress
import os
import re
import secrets
import shutil
import subprocess
import sys
from pathlib import Path

GATE_DIR = Path(__file__).resolve().parent
AUTHELIA_IMAGE = "authelia/authelia:4.39.12"
STACK_RE = re.compile(r"^[a-z0-9][a-z0-9-]{0,48}[a-z0-9]$")
USER_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,31}$")
DOMAIN_LABEL_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")


def validate_stack(stack: str) -> str:
    if not STACK_RE.match(stack):
        raise ValueError("stack must be 2-50 lowercase alphanumeric/hyphen characters")
    return stack


def validate_domain(domain: str) -> str:
    cleaned = domain.strip().lower().rstrip(".")
    labels = cleaned.split(".")
    # Require a dedicated subdomain (e.g. torah.web10.app), never a bare apex
    # like web10.app that would leak a demo cookie across other deployments.
    if len(labels) < 3 or any(not DOMAIN_LABEL_RE.match(lbl) for lbl in labels):
        raise ValueError(
            "domain must be a dedicated subdomain with at least 3 labels (e.g. torah.web10.app), never bare web10.app"
        )
    return cleaned


def validate_lan_ip(value: str) -> str:
    addr = ipaddress.IPv4Address(value.strip())
    if not addr.is_private and not addr.is_loopback:
        raise ValueError("lan-ip must be a private LAN or loopback IPv4 address")
    return str(addr)


def validate_username(username: str) -> str:
    cleaned = username.strip().lower()
    if not USER_RE.match(cleaned):
        raise ValueError("username must be lowercase alphanumeric/._- (1-32 chars)")
    return cleaned


def cookie_name_for(stack: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", stack.lower()).strip("_")
    return f"web10_gate_{slug}"


def substitute(template_text: str, mapping: dict[str, str]) -> str:
    out = template_text
    for key, val in mapping.items():
        out = out.replace(f"${{{key}}}", val)
    return out


def yaml_single_quote(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def write_private(path: Path, content: str, mode: int = 0o600) -> None:
    path.write_text(content, encoding="utf-8")
    os.chmod(path, mode)


def generate_argon2_hash(password: str) -> str:
    docker = shutil.which("docker")
    if not docker:
        raise RuntimeError("docker is required to hash passwords with Authelia's crypto CLI")
    proc = subprocess.run(
        [
            docker,
            "run",
            "--rm",
            "-i",
            AUTHELIA_IMAGE,
            "authelia",
            "crypto",
            "hash",
            "generate",
            "argon2",
            "--stdin",
        ],
        input=f"{password}\n",
        text=True,
        capture_output=True,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"Authelia hash generation failed (exit {proc.returncode})")
    for line in proc.stdout.splitlines():
        if line.startswith("Digest:"):
            digest = line.split(":", 1)[1].strip()
            if digest.startswith("$argon2id$"):
                return digest
        if line.strip().startswith("$argon2id$"):
            return line.strip()
    raise RuntimeError("Authelia output did not contain an $argon2id$ digest")


def read_password(from_stdin: bool) -> str:
    if from_stdin:
        pw = sys.stdin.readline().rstrip("\r\n")
    else:
        pw = getpass.getpass("Demo gate password: ")
        confirm = getpass.getpass("Confirm demo gate password: ")
        if pw != confirm:
            raise ValueError("passwords do not match")
    if len(pw) < 12:
        raise ValueError("demo gate password must be at least 12 characters")
    return pw


def render_instance(
    *,
    stack: str,
    domain: str,
    lan_ip: str,
    username: str = "demo",
    display_name: str | None = None,
    password_hash: str,
    out_root: Path | None = None,
) -> Path:
    stack = validate_stack(stack)
    domain = validate_domain(domain)
    lan_ip = validate_lan_ip(lan_ip)
    username = validate_username(username)
    label = display_name.strip() if display_name else f"{domain} Demo"
    cookie_name = cookie_name_for(stack)

    root = out_root if out_root is not None else (GATE_DIR / "instances")
    instance_dir = root / stack
    if instance_dir.exists():
        raise FileExistsError(f"instance directory already exists: {instance_dir}")

    secrets_dir = instance_dir / "secrets"
    data_dir = instance_dir / "data"
    secrets_dir.mkdir(parents=True, mode=0o700)
    data_dir.mkdir(parents=True, mode=0o700)
    os.chmod(instance_dir, 0o700)

    for secret_file in ("session_secret", "storage_key", "reset_jwt_secret"):
        write_private(secrets_dir / secret_file, secrets.token_hex(32) + "\n", 0o600)

    authelia_tpl = (GATE_DIR / "authelia-configuration.yml.example").read_text(encoding="utf-8")
    nginx_tpl = (GATE_DIR / "nginx-demo-front.conf.template").read_text(encoding="utf-8")

    subs = {
        "STACK": stack,
        "DEMO_DOMAIN": domain,
        "GATE_COOKIE_NAME": cookie_name,
    }
    write_private(instance_dir / "authelia-configuration.yml", substitute(authelia_tpl, subs), 0o600)
    write_private(instance_dir / "nginx-demo-front.conf", substitute(nginx_tpl, subs), 0o644)

    users_yml = (
        "# Generated out of band by init-demo-gate.sh — NEVER commit.\n"
        "users:\n"
        f"  {username}:\n"
        f"    displayname: {yaml_single_quote(label)}\n"
        "    disabled: false\n"
        f"    password: {yaml_single_quote(password_hash)}\n"
        f"    email: {yaml_single_quote(f'{username}@invalid.local')}\n"
        "    groups:\n"
        "      - demo\n"
    )
    write_private(instance_dir / "users_database.yml", users_yml, 0o600)

    env_text = (
        f"STACK={stack}\n"
        f"DEMO_DOMAIN={domain}\n"
        f"DEMO_LAN_IP={lan_ip}\n"
        f"GATE_INSTANCE_DIR={instance_dir.resolve()}\n"
        f"GATE_COOKIE_NAME={cookie_name}\n"
    )
    write_private(instance_dir / ".env", env_text, 0o600)
    return instance_dir


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Create an isolated per-deployment demo password gate.")
    parser.add_argument("--stack", required=True, help="Unique stack prefix, e.g. web10-torah-demo")
    parser.add_argument("--domain", required=True, help="Dedicated demo subdomain, e.g. torah.web10.app")
    parser.add_argument("--lan-ip", required=True, help="Private LAN IPv4 to bind the demo front proxy")
    parser.add_argument("--username", default="demo", help="Gate login username (default: demo)")
    parser.add_argument("--display-name", default=None, help="Display name shown in Authelia")
    parser.add_argument("--password-stdin", action="store_true", help="Read gate password from stdin instead of prompting")
    parser.add_argument(
        "--out-root",
        default=None,
        help="Override instances root directory (default: whitelabel-demo/gate/instances)",
    )
    parser.add_argument(
        "--placeholder-hash",
        action="store_true",
        help="Write a clearly invalid placeholder hash instead of invoking Docker (dry-run/test only)",
    )
    args = parser.parse_args(argv)

    try:
        if args.placeholder_hash:
            pw_hash = "REPLACE_WITH_ARGON2ID_HASH_GENERATED_OUT_OF_BAND"
        else:
            pw = read_password(args.password_stdin)
            pw_hash = generate_argon2_hash(pw)

        out_root = Path(args.out_root) if args.out_root else None
        instance_dir = render_instance(
            stack=args.stack,
            domain=args.domain,
            lan_ip=args.lan_ip,
            username=args.username,
            display_name=args.display_name,
            password_hash=pw_hash,
            out_root=out_root,
        )
    except (ValueError, FileExistsError, RuntimeError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1

    print(f"Created isolated gate instance: {instance_dir}")
    print(f"Bring up with:\n  docker compose -p {args.stack}-gate --env-file {instance_dir}/.env -f {GATE_DIR / 'docker-compose.gate.yml'} up -d")
    print(f"Verify with:\n  BASE_DOMAIN={args.domain.strip().lower()} {GATE_DIR / 'verify-gate.sh'}")
    if args.placeholder_hash:
        print("NOTE: placeholder hash used — replace password in users_database.yml before starting.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
