"""One cold-cache same-guest Rust-vs-Python tally diagnostic, never production."""
import argparse
import asyncio
from datetime import UTC, datetime
from functools import partial
import os
from pathlib import Path
import subprocess

from arm_f_native import save
from costfn_task import digest, read
import dau_form_replay as form
import dau_prepared_replay as restore
from dau_rust_tally import HOST_DIR
import dau_sustain_live as live
from dau_valkey_cache import Connection
from dau_valkey_retest import HOST_SOCKET, snapshot
import engagement_cells as cells
import engagement_modern as modern

CONTROL = '86d91fc53c87210930c45f3b3780e69c62118ae7'
RUST_STOP = '4a08cb9c6d2d17312cff81434c55f78c7cd81b49'
PINNED_IMAGE = 'valkey/valkey@sha256:c3b7a10e8080c9de0c61791a78c791b293fa440e791d7b67bcd2be968f3446a7'


def verify_control(root, lease, control_sha, native_sha, source):
    repo = Path(__file__).resolve().parents[3]
    git = partial(subprocess.check_output, cwd=repo, text=True)
    marker = root / 'dau-900-valkey.json'
    prior = read(marker)
    active = root / 'cells/dau-sustain/live'
    cal = read(active / 'calibration.json')
    traces = read(active / 'read-spool-calibration.json')
    if (lease.get('droplet_id') != 627423160 or prior.get('source') != CONTROL or prior.get('status') != 'STOPPED'
            or cal['drained'] is not False or any(cal['counts'].get(k) != 900 for k in ('offered', 'completed'))
            or traces['exact_ordered_parity'] != 'PASS' or traces['exact_ids'] != 3600
            or read(active / 'api-metadata-native.json') != dict(expected=3600, verified=3600, pending=0)
            or read(active / 'slot-ledger-summary.json')['CAL-BURST']['native_missing'] != 0
            or digest(Path('/opt/dau-900-valkey-evidence.tar.gz')) != control_sha
            or digest(Path(HOST_DIR) / 'dau_rust_tally.abi3.so') != native_sha
            or git(['git', 'rev-parse', 'HEAD']).strip() != source or git(['git', 'status', '--porcelain'])
            or git(['git', 'rev-parse', 'HEAD^']).strip() != CONTROL):
        raise ValueError('Rust diagnostic must bind the verified Valkey control and exact successor')
    restore.deadline_guard(lease, root, stage='parity')
    image = git(['docker', 'inspect', '--format', '{{.Config.Image}}', 'dau-valkey-627423160']).strip()
    if image != PINNED_IMAGE:
        raise ValueError('Valkey control image changed')
    return prior


def verify_forms_retry(root, lease, control_sha, native_sha, source):
    repo = Path(__file__).resolve().parents[3]
    git = partial(subprocess.check_output, cwd=repo, text=True)
    old = read(root / 'dau-900-rust-tally.json')
    cal = read(root / 'cells/dau-sustain/live/calibration.json')
    counts = cal['counts']
    if (lease.get('droplet_id') != 627423160 or old['source'] != RUST_STOP or old['shadow_exact'] != 900
            or old['status'] != 'STOPPED' or cal['drained'] is not False
            or (counts['scheduled'], counts['offered'], counts['completed'], counts['missed_phase_deadline']) != (900, 898, 898, 2)
            or digest(Path('/opt/dau-900-rust-tally-evidence.tar.gz')) != control_sha
            or digest(Path(HOST_DIR) / 'dau_rust_tally.abi3.so') != native_sha or old['native_sha256'] != native_sha
            or git(['git', 'rev-parse', 'HEAD']).strip() != source or git(['git', 'status', '--porcelain'])
            or git(['git', 'rev-parse', 'HEAD^']).strip() != RUST_STOP
            or os.getpriority(os.PRIO_PROCESS, 0) != -5):
        raise ValueError('generic-only retry requires the exact archived 898-offer stop, native binary and controller priority')
    restore.deadline_guard(lease, root, stage='parity')
    if git(['docker', 'inspect', '--format', '{{.Config.Image}}', 'dau-valkey-627423160']).strip() != PINNED_IMAGE:
        raise ValueError('Valkey control image changed')
    return old


def main(root, lease, control_sha, native_sha, source, *, forms_retry=False):
    name = 'dau-900-rust-forms' if forms_retry else 'dau-900-rust-tally'
    marker = root / (name + '.json')
    if marker.exists():
        raise ValueError('Rust diagnostic already consumed')
    verify = verify_forms_retry if forms_retry else verify_control
    prior = verify(root, lease, control_sha, native_sha, source)
    client = Connection(HOST_SOCKET)
    approval_path = root / 'admission.json'
    approval = read(approval_path)
    if approval.get('dau_rust_tally') or client.command('PING') != b'PONG':
        raise ValueError('unexpected active treatment or unavailable private Valkey')
    modern.install_sessions()
    disk = live.engine_disk(modern.Session(root))
    row = dict(status='PARITY_RUNNING' if forms_retry else 'SHADOW_RUNNING', source=source,
        forms_only=forms_retry, control_sha256=control_sha, native_sha256=native_sha,
        host_reserve_bytes=prior['host_reserve_bytes'], started_utc=datetime.now(UTC).isoformat())
    save(marker, row)

    def cold():
        if (client.command('FLUSHDB', 'SYNC') != b'OK' or client.command('CONFIG', 'RESETSTAT') != b'OK'
                or client.command('DBSIZE') != 0):
            raise ValueError('fresh matched Valkey cell required')

    def run(mode, gate):
        save(approval_path, dict(approval, dau_valkey_cache=True, dau_rust_tally=mode, dau_forms_only=forms_retry))
        try:
            return asyncio.run(live.run(root, sample_debt=partial(live.resource_debt, disk=disk),
                verify_storage=lambda _root, _out: dict(outcome='NOT_RUN_PEAK_ONLY'),
                verify_delivery_stability=live.append_only_audit, pretraffic=gate, skip_restore_spots=True))
        finally:
            cells.stop(root)

    async def shadow(*args):
        await form.refresh_gate(*args)
        output, driver = args[1:3]
        path = output / 'preparation-oracle-parity.json'
        proof = read(path)
        counters = form.metrics(driver.http, proof['verified'])
        if (proof['readers'] != 900 or proof['exact_ordered_parity'] != 'PASS' or counters.get('rust_tally:rendered') != 900
                or not form.cache_state(output)['entries']):
            raise ValueError('require exactly 900 Rust renders and real HTTP response parity')
        if forms_retry:
            if (not any(key.startswith('form:') and key.endswith(':hit') for key in counters)
                    or not counters.get('resolution:main-sql:bypassed')
                    or any(key.startswith('resolution:') and not key.endswith(':bypassed') for key in counters)
                    or counters.get('rust_tally:shadow_exact')):
                raise ValueError('generic forms must be reused without reader-specific cache access or Python shadow')
            row.update(parity_sha256=digest(path), parity_exact=900, parity_counters=counters)
        else:
            if counters.get('rust_tally:shadow_exact') != 900:
                raise ValueError('require exactly 900 Rust/Python AST matches')
            row.update(shadow_sha256=digest(path), shadow_exact=900,
                shadow_rust_cpu_ns=counters['rust_tally:cpu_ns'], shadow_rust_wall_ns=counters['rust_tally:wall_ns'])
        return False

    try:
        cold()
        run('rust' if forms_retry else 'shadow', shadow)
        save(root / (name + '-parity-cache.json'), snapshot(client))
        restore.deadline_guard(lease, root, stage='workload')
        cold()
        row['status'] = 'WORKLOAD_RUNNING'
        save(marker, row)
        result = run('rust', form.diverse_gate)
        row.update(status='PEAK_COMPLETE' if result['status'] in (
            'CALIBRATION_ONLY_CONTROL', 'CALIBRATION_STORAGE_STOP') else result['status'])
    except Exception as error:
        row.update(status='STOPPED', failure_class=type(error).__name__)
        raise
    finally:
        row.update(finished_utc=datetime.now(UTC).isoformat())
        save(marker, row)
        try:
            save(root / (name + '-final-cache.json'), snapshot(client))
        finally:
            save(approval_path, approval)
            client.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    parser.add_argument('lease', type=Path)
    parser.add_argument('control_sha256')
    parser.add_argument('native_sha256')
    parser.add_argument('source')
    parser.add_argument('--forms-retry', action='store_true')
    args = parser.parse_args()
    main(args.root.resolve(), read(args.lease), args.control_sha256, args.native_sha256, args.source,
        forms_retry=args.forms_retry)
