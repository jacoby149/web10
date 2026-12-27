"""One same-guest Valkey diagnostic using the archived SQLite control."""
import argparse
import asyncio
from datetime import UTC, datetime
from functools import partial
from pathlib import Path
import subprocess

from arm_f_native import save
from costfn_task import digest, read
import dau_form_replay as form
import dau_prepared_replay as restore
import dau_sustain_live as live
from dau_valkey_cache import Connection
import engagement_cells as cells
import engagement_modern as modern

ORIGINAL = '4140e14fff96240c11338aa53f117dd3b58ef6fe'
HOST_SOCKET = '/opt/dau-valkey/cache.sock'
MIB = 1024**2


def prepare(root, lease, verified, client):
    archive = Path('/opt/dau-900-active-profile.tar.gz')
    control = root / 'cells/dau-sustain/live'
    approval = read(root / 'admission.json')
    prepared = read(root / restore.DIVERSE_PREPARE_MARKER)
    calibration = read(control / 'calibration.json')
    receipts = read(control / 'read-spool-calibration.json')
    if (lease.get('droplet_id') != 627423160 or digest(archive) != verified
            or approval.get('dau_valkey_cache') or not approval.get('dau_peak_only')
            or approval.get('dau_diverse_readers') != 900 or not approval.get('dau_memory_rebalance')
            or prepared['source'] != ORIGINAL or approval['hybrid_k20_source_commit'] != ORIGINAL
            or prepared['shell_sha256'] != digest(root / restore.DIVERSE_SHELL)
            or calibration.get('drained') is not False
            or any(calibration['counts'].get(k) != 900 for k in ('offered', 'finished', 'completed'))
            or receipts['exact_ordered_parity'] != 'PASS' or receipts['exact_ids'] != 3600
            or read(control / 'api-metadata-native.json') != dict(expected=3600, verified=3600, pending=0)
            or read(control / 'writer-only-calibration.json')['counts'] != [dict(inserts=0, rows=0)]
            or client.command('PING') != b'PONG' or client.command('DBSIZE') != 0):
        raise ValueError('exact stopped SQLite control and new private Valkey required')
    cache_limit = int(subprocess.check_output(['docker', 'inspect', '--format', '{{.HostConfig.Memory}}',
        'dau-valkey-627423160'], text=True))
    guest = restore.deadline_guard(lease, root, stage='parity')
    reserve = (guest['guest_memory_bytes'] - sum(approval['dau_envelope'][k]
        for k in ('api_bytes', 'container_bytes', 'minio_bytes')) - cache_limit)
    if cache_limit != 96 * MIB or reserve < 3840 * MIB:
        raise ValueError('Valkey sidecar would breach the admitted host reserve')
    return approval, reserve


def snapshot(client):
    return dict(entries=client.command('DBSIZE'),
        **{name: client.command('INFO', name).decode() for name in ('memory', 'stats', 'commandstats')})


def main(root, lease, verified, source):
    repo = Path(__file__).resolve().parents[3]
    git = partial(subprocess.check_output, cwd=repo, text=True)
    if (git(['git', 'rev-parse', 'HEAD']).strip() != source or git(['git', 'status', '--porcelain'])
            or git(['git', 'rev-parse', 'HEAD^']).strip() != ORIGINAL):
        raise ValueError('require a clean Valkey-only successor of the SQLite serving source')
    marker = root / 'dau-900-valkey.json'
    if marker.exists():
        raise ValueError('Valkey diagnostic already consumed')
    client = Connection(HOST_SOCKET)
    approval, reserve = prepare(root, lease, verified, client)
    modern.install_sessions()
    row = dict(status='PARITY_RUNNING', source=source, sqlite_control_sha256=verified,
        base=ORIGINAL, host_reserve_bytes=reserve, started_utc=datetime.now(UTC).isoformat())
    save(marker, row)
    save(root / 'admission.json', dict(approval, dau_valkey_cache=True))
    session = modern.Session(root)
    disk = live.engine_disk(session)

    def trial(gate):
        try:
            return asyncio.run(live.run(root, sample_debt=partial(live.resource_debt, disk=disk),
                verify_storage=lambda _root, _out: dict(outcome='NOT_RUN_PEAK_ONLY'),
                verify_delivery_stability=live.append_only_audit, pretraffic=gate, skip_restore_spots=True))
        finally:
            cells.stop(root)

    async def parity(*args):
        await form.refresh_gate(*args)
        out = args[1]
        proof = read(out / 'preparation-oracle-parity.json')
        if proof['readers'] != 900 or proof['exact_ordered_parity'] != 'PASS' or not form.cache_state(out)['entries']:
            raise ValueError('Valkey parity requires all 900 readers and exercised cache')
        return False

    try:
        trial(parity)
        proof = root / 'cells/dau-sustain/live/preparation-oracle-parity.json'
        row.update(status='WORKLOAD_RUNNING', valkey_parity_sha256=digest(proof))
        save(root / 'dau-900-valkey-parity-cache.json', snapshot(client))
        if client.command('FLUSHDB', 'SYNC') != b'OK' or client.command('CONFIG', 'RESETSTAT') != b'OK':
            raise ValueError('could not open a fresh Valkey cell for the timed workload')
        restore.deadline_guard(lease, root, stage='workload')
        if client.command('DBSIZE') != 0:
            raise ValueError('Valkey workload cache is not cold')
        save(marker, row)
        result = trial(form.diverse_gate)
        row.update(status='PEAK_COMPLETE' if result['status'] in (
            'CALIBRATION_ONLY_CONTROL', 'CALIBRATION_STORAGE_STOP') else result['status'])
    except Exception as error:
        row.update(status='STOPPED', failure_class=type(error).__name__)
        raise
    finally:
        row.update(finished_utc=datetime.now(UTC).isoformat())
        save(marker, row)
        try:
            save(root / 'dau-900-valkey-final-cache.json', snapshot(client))
        finally:
            client.close()
            save(root / 'admission.json', approval)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    parser.add_argument('lease', type=Path)
    parser.add_argument('control_sha256')
    parser.add_argument('source')
    args = parser.parse_args()
    main(args.root.resolve(), read(args.lease), args.control_sha256, args.source)
