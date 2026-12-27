"""Exact presets for the two fresh sizing diagnostics; no cloud side effects."""
from dataclasses import dataclass
from fractions import Fraction

TASK = 'dau-sizing-pair-atl1-20261208'
SECONDS = 6 * 3600
GIB = 1024**3
VALKEY = 96 * 1024**2
PAUSED = 'sizing paused: direct-tally HTTP/native parity is pending; see DAU-SIZING-PAIR.md'


@dataclass(frozen=True)
class Sizing:
    slug: str
    hourly: float
    cpus: int
    ram_gib: int
    profile: str
    workers: int
    feeds: int
    api: int
    engine: int
    server: int

    @property
    def provider_spec(self):
        return self.cpus, self.ram_gib * 1024, 80, self.hourly

    @property
    def caps(self):
        return dict(api_bytes=self.api * GIB, container_bytes=self.engine * GIB,
            server_bytes=self.server * GIB, minio_bytes=GIB // 2)

    def budget(self, usable):
        if not (self.ram_gib - 2) * GIB <= usable <= self.ram_gib * GIB:
            raise ValueError('expected the full provider RAM class without a kernel override')
        caps = self.caps
        reserve = usable - sum(caps[k] for k in ('api_bytes', 'container_bytes', 'minio_bytes')) - VALKEY
        if reserve < 15 * GIB // 4:
            raise ValueError('sizing cell requires at least 3.75 GiB guest reserve after Valkey')
        return dict(**caps, valkey_bytes=VALKEY, guest_usable_bytes=usable, unassigned_bytes=reserve)

    def burst(self, template):
        if template['name'] != 'CAL-BURST' or template['duration_s'] != 60:
            raise ValueError('sizing uses the exact 60-second peak criterion')
        return dict(template, rate=float(Fraction(self.feeds, 60)))


ARMS = {
    '500k': Sizing('g5-16vcpu-32gb-80gb', .58828, 16, 32, 'reader-12x8-sizing-v1', 12, 450, 8, 18, 14),
    '1m': Sizing('g5-32vcpu-64gb-80gb', 1.16559, 32, 64, 'reader-24x8-sizing-v1', 24, 900, 14, 40, 32),
}


def for_record(record):
    key = record.get('dau_sizing_arm')
    if key is None and record.get('costfn_task_id') != TASK:
        return None
    if record.get('costfn_task_id') != TASK or key not in ARMS or record.get('dau_peak_only') is not True:
        raise ValueError('exact named sizing peak admission required')
    return ARMS[key]


def require_preflight_only(record, requested):
    """No named sizing lease can reach a timed stage through this path."""
    shape = for_record(record)
    if shape is None:
        if requested or record.get('dau_sizing_preflight_only'):
            raise ValueError('sizing preflight requires an exact named sizing arm')
        return False
    if requested is not True or record.get('dau_sizing_preflight_only') is not True:
        raise ValueError(PAUSED)
    return True
