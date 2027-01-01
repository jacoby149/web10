"""Identity and memory profiles for the web10 rack research VM (VM 104).

The DigitalOcean entry points keep their own host checks. Rack work goes through
this module so neither path can be mistaken for the other.
"""
import os
import platform
import socket
from pathlib import Path

HOSTNAME = "web10-research"
VENDOR = Path("/sys/class/dmi/id/sys_vendor")
GIB = 1024**3
# Same API/engine/server split as the two dau_sizing.py arms, without cloud SKUs.
PROFILES = {
    "16x32": {"cpus": 16, "ram_gib": 32, "api_gib": 8, "engine_gib": 18, "server_gib": 14},
    "32x64": {"cpus": 32, "ram_gib": 64, "api_gib": 14, "engine_gib": 40, "server_gib": 32},
}


def require():
    """Refuse every machine except the isolated research VM, production included."""
    if (platform.system() != "Linux" or socket.gethostname() != HOSTNAME
            or VENDOR.read_text().strip() != "QEMU"):
        raise ValueError(f"rack runs are restricted to the {HOSTNAME} VM")
    return "rack:" + HOSTNAME


def profile(name):
    """The named profile, only when the VM is currently that size."""
    chosen = PROFILES[name]
    memory = os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")
    if os.cpu_count() != chosen["cpus"] or not (chosen["ram_gib"] - 2) * GIB <= memory <= chosen["ram_gib"] * GIB:
        raise ValueError(f"VM is not sized for {name}: {os.cpu_count()} CPUs, {memory / GIB:.1f} GiB")
    return {**chosen, "name": name, "usable_bytes": memory}


def environment(chosen, workers):
    return {"RACK_API_GIB": str(chosen["api_gib"]), "RACK_ENGINE_GIB": str(chosen["engine_gib"]),
            "RACK_SERVER_BYTES": str(chosen["server_gib"] * GIB), "RACK_WORKERS": str(workers)}
