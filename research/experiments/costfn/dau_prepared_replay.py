"""Profile then replay the one admitted, sealed DAU store without rebuilding it."""
import argparse
import asyncio
from datetime import UTC, datetime, timedelta
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import uuid

import arm_f_cloud as cloud
from arm_f_native import save
import arm_t
from costfn_task import digest, read
import dau_reader_cpu_profile as profiling
import dau_diverse_fanout as fanout_extension
import dau_serving_bundle as serving
import dau_sustain_live as live
import dau_sustain_memory as memory
import dau_sustain_readers as readers
import dau_sustain_run as run
import dau_sustain_scope_proof as scope
import engagement_certificates as certificates
import engagement_cells as cells
import engagement_composition_setup as parts
import engagement_modern as modern


ORIGINAL_HOST = 624558088
SEAL = '5f0f94833046ac2ef84479784caf252cc381a6f145784eab5709eb8977d0b361'

# The 900 distinct-reader shell (DAU-DIVERSE-900.md): derived on the working
# copy, receipted, and separate from the byte-sealed 150-reader shell.
DIVERSE_SELECTION = 'dau-diverse-900-selection.json'
DIVERSE_ORACLES = 'dau-diverse-900-oracles'
DIVERSE_SCOPES = 'dau-diverse-900-scopes'
DIVERSE_WRITER_POOL = 'dau-diverse-writer-pool-900.json'
DIVERSE_BUNDLE = 'dau-diverse-900-cell-bundle.json'
DIVERSE_SHELL = 'dau-diverse-900-shell.json'
DIVERSE_PREPARE_MARKER = 'dau-diverse-900-prepare.json'
DIVERSE_RECEIPT_REPAIR = 'dau-diverse-900-receipt-repair.json'


def diverse_shell_source(root, executing):
    path = root / DIVERSE_RECEIPT_REPAIR
    if not path.is_file():
        return executing
    value = read(path)
    if value['executing_source'] != executing or value['shell_sha256'] != digest(root / DIVERSE_SHELL):
        raise ValueError('invalid source binding for the 900-reader continuation')
    return value['original_source']


def stage_reserve(lease, stage):
    if lease.get('dau_peak_only') is True:
        return timedelta(minutes={'scope': 150, 'restore': 30, 'candidate-control': 10,
            'parity': 30, 'workload': 15}[stage])
    return timedelta(minutes=55)


def deadline_guard(lease, root, *, stage=None):
    cloud.validate(lease)
    now = datetime.now(UTC)
    portable = cloud.portable_replay(lease)
    compact = cloud.memory_capped(lease)
    capped32 = cloud.ram_ceiling(lease)
    shape = cloud.sizing(lease)
    expected = datetime.fromtimestamp(lease['budget_deadline'] if portable else lease['deadline'], UTC)
    actual = subprocess.check_output(['systemctl', 'show', 'fanout-hard-stop.timer',
        '-p', 'NextElapseUSecRealtime', '--value'], text=True).strip()
    if (lease.get('cancelled') or lease.get('cleanup_verified')
            or not portable and (not cloud.prepared_dau(lease) or lease.get('restored_snapshot_id') != cloud.PREPARED_DAU)
            or lease['droplet_id'] == ORIGINAL_HOST or lease['droplet_id'] != arm_t.digitalocean_id()
            or actual != expected.strftime('%a %Y-%m-%d %H:%M:%S UTC')):
        raise ValueError('exact fresh restored lease and armed backstop required')
    if now >= expected - stage_reserve(lease, stage):
        raise ValueError(f'insufficient time before hard stop for {stage or "stage"}')
    subprocess.run(['systemctl', 'is-active', '--quiet', 'fanout-hard-stop.timer'], check=True)
    # Do not start on a delivery state whose dedupe TTL could expire during
    # profiling, calibration, the complete contracted windows or native drain.
    prepared = read(root / 'costfn-task-snapshotprep.json')['attempts'][-1]
    refresh = root / 'dau-delivery-refresh.json'
    ledger = lease.get('costfn_task_id') in cloud.DAU_LEDGER_TASKS
    if ledger and refresh.is_file():
        prepared = read(refresh)
        if prepared['host'] != lease['droplet_id'] or prepared['seal'] != SEAL or prepared['rows'] <= 0:
            raise ValueError('fresh delivery proof does not match this sealed copy')
    if not (ledger and not refresh.is_file()) and now >= datetime.fromisoformat(prepared['started_utc']) + timedelta(hours=22):
        raise ValueError('prepared reader delivery window too old to run writer-only experiment')
    if shape is not None:
        guest = run.verify_diverse_guest(min_cpus=shape.cpus, min_memory_gib=shape.ram_gib - 2)
        if any(option.startswith('mem=') for option in Path('/proc/cmdline').read_text().split()):
            raise ValueError('sizing requires the full provider RAM without a kernel override')
        guest['sizing_budget'] = shape.budget(guest['guest_memory_bytes'])
    else:
        guest = run.verify_diverse_guest(min_cpus=32 if capped32 else 16, min_memory_gib=30) if compact else run.verify_diverse_guest()
    if portable:
        work = read(root.parent / 'portable-work.json')
        cpus = shape.cpus if shape else 32 if capped32 else 16 if compact else 64
        if (guest['guest_logical_cpus'] != cpus or guest['process_available_logical_cpus'] != cpus
                or work['export_sha256'] != lease.get('export_sha256') or work['status'] != 'NATIVE_REVALIDATION_REQUIRED'
                or work['source_snapshot'] != cloud.PREPARED_DAU or Path(work['state_root']) != root):
            raise ValueError('admitted guest size or verified portable working copy mismatch')
    if compact:
        guest['compact_memory_budget'] = memory.compact_budget(guest['guest_memory_bytes'], capped32=capped32,
            rebalance=lease.get('dau_memory_rebalance') is True)
    if capped32 and ('mem=32G' not in Path('/proc/cmdline').read_text().split() or guest['guest_memory_bytes'] > 32 * serving.GIB):
        raise ValueError('32-vCPU guest requires the verified kernel RAM ceiling')
    if lease.get('slot_arm') == 'expanded':
        guest['slot_memory_budget'] = memory.expanded_budget(guest['guest_memory_bytes'])
    return guest


def initial_receipts(root):
    original = root / 'dau-replay-original'
    paths = ['admission.json', 'evidence/operation.json', 'certification.json',
        'profile-ordinary.json', 'profile-fixture.json']
    paths.extend(str(path.relative_to(root)) for path in certificates.receipt_paths(root).values())
    if not original.exists():
        stage = original.with_suffix('.staging')
        stage.mkdir(mode=0o700)
        for relative in paths:
            target = stage / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(root / relative, target)
        stage.rename(original)
    certificate = read(original / 'certification.json')
    for key, path in certificates.receipt_paths(root).items():
        relative = path.relative_to(root)
        if (digest(original / relative) != certificate['receipts'][key]
                or read(original / relative)['droplet_id'] != ORIGINAL_HOST):
            raise ValueError('restored source certificate receipt changed')
    return original, certificate


def admission(root, lease, original, profile, *, query_cache=None, candidate_batch=False, require_shell=True):
    src = Path(__file__).resolve().parents[3]
    sha = subprocess.check_output(['git', '-C', str(src), 'rev-parse', 'HEAD'], text=True).strip()
    subprocess.run(['git', '-C', str(src), 'diff', '--quiet', 'HEAD'], check=True)
    inherited = read(original / 'admission.json')
    if inherited['droplet_id'] != ORIGINAL_HOST or inherited['costfn_task_id'] != 'dau-headroom-20261129':
        raise ValueError('unexpected snapshot predecessor')
    def stamp(field):
        return datetime.fromtimestamp(lease[field], UTC).isoformat()
    value = dict(inherited, droplet_id=lease['droplet_id'], costfn_task_id=lease['costfn_task_id'],
        approved_utc=stamp('created_epoch'), deadline_utc=stamp('deadline'), hybrid_k20_source_commit=sha,
        dau_serving_profile=profile, dau_prepared_snapshot_id=cloud.PREPARED_DAU)
    if query_cache is not None:
        from dau_shared_cache import TAG

        if lease['costfn_task_id'] not in (cloud.DAU_CACHE_TASK, cloud.DAU_PORTABLE64_TASK, *cloud.DAU_LEDGER_TASKS) or query_cache != TAG or profile not in serving.REPLAY_PROFILES:
            raise ValueError('the shared cache is limited to the admitted eight-worker profiles')
        value['dau_query_cache'] = TAG
    if candidate_batch:
        if query_cache is None and not (lease.get('costfn_task_id') == cloud.DAU_CAPPED_TASK and lease.get('cache_arm') == 'off'):
            raise ValueError('candidate batching needs the admitted shared-cache successor')
        value['dau_candidate_batch'] = 'initial-union-v1'
    compact = cloud.memory_capped(lease)
    capped32 = cloud.ram_ceiling(lease)
    shape = cloud.sizing(lease)
    if cloud.portable_replay(lease):
        value['dau_portable_64'] = lease['export_sha256']
        value['dau_host'] = dict(value['dau_host'], size=lease['size'], region='atl1',
            expected_guest_logical_cpus=shape.cpus if shape else 32 if capped32 else 16 if compact else 64, price_hourly=lease['hourly_usd'],
            storage_class='400 GiB network block volume', backstop_h=24)
    if lease['costfn_task_id'] in cloud.DAU_LEDGER_TASKS:
        value.update(dau_slot_ledger=True, dau_envelope=dict(value['dau_envelope'], api_bytes=serving.SLOT_API_BYTES),
            dau_host=dict(value['dau_host'], region=lease['region']))
    if lease['costfn_task_id'] in (cloud.DAU_ASYNC_LEDGER_TASK, cloud.DAU_INGRESS_TASK, cloud.DAU_DIRECT_TASK, cloud.DAU_STDOUT_TASK):
        value.update(dau_slot_async_read_receipts=True, dau_slot_parity_direct=True)
    if lease['costfn_task_id'] in (cloud.DAU_INGRESS_TASK, cloud.DAU_DIRECT_TASK, cloud.DAU_STDOUT_TASK):
        value['dau_ingress_ledger'] = True
    if lease['costfn_task_id'] in (cloud.DAU_DIRECT_TASK, cloud.DAU_STDOUT_TASK):
        value['dau_direct_ingress'] = True
    if lease['costfn_task_id'] == cloud.DAU_STDOUT_TASK:
        value['dau_defer_stdout'] = True
    if lease['costfn_task_id'] in (cloud.DAU_LOG_WRITER_TASK, cloud.DAU_COMPACT_TASK, cloud.DAU_CAPPED_TASK,
            *cloud.DAU_DIVERSE_TASKS):
        value.update(dau_api_log_writer=True, dau_direct_ingress=True, dau_ingress_ledger=True,
            dau_defer_stdout=True, dau_slot_async_read_receipts=True, dau_slot_parity_direct=True)
    if compact:
        if lease.get('dau_memory_rebalance') is True:
            value['dau_memory_rebalance'] = True
        value['dau_envelope'] = dict(value['dau_envelope'], **serving.compact_caps(lease))
    if shape is not None:
        value.update(dau_sizing_arm=lease['dau_sizing_arm'], dau_memory_rebalance=True, dau_direct_tallies=True,
             dau_envelope=dict(value['dau_envelope'], **shape.caps))
        if query_cache is not None:
            value.update(dau_valkey_cache=True, dau_forms_only=True)
    if lease['costfn_task_id'] == cloud.DAU_CAPPED_TASK:
        if lease.get('cache_arm') not in ('on', 'off'):
            raise ValueError('explicit cache treatment required')
        value['dau_no_app_cache'] = lease['cache_arm'] == 'off'
    if lease.get('slot_receipt_batch') is True:
        used = read(root / 'dau-slot-receipt-batch-used.json')
        if lease['costfn_task_id'] != cloud.DAU_ATL_LEDGER_TASK:
            raise ValueError('read receipt batching requires the archived same-host diagnostic stop')
        if used['successor_source'] != sha:
            repair = read(root / 'dau-slot-parity-transport-repair.json')
            if (repair['source'], repair['successor'], repair['failure_class']) != (used['successor_source'], sha, 'TimeoutExpired') or len(repair['offhost_sha256']) != 64:
                raise ValueError('read receipt batching source differs from its admitted transport-only repair')
            value['dau_slot_parity_direct'] = True
        value['dau_slot_batch_read_receipts'] = True
    if lease.get('slot_comparison') is not None:
        if not cloud.portable64(lease) or lease['slot_comparison'] != serving.SLOT_COMPARISON:
            raise ValueError('slot comparison requires the portable lease')
        expanded = lease['slot_arm'] == 'expanded'
        caps = serving.SLOT_EXPANDED_CAPS if expanded else dict(api_bytes=serving.SLOT_API_BYTES)
        value.update(dau_slot_comparison=serving.SLOT_COMPARISON, dau_slot_arm='treatment' if expanded else lease['slot_arm'],
            dau_envelope=dict(value['dau_envelope'], **caps))
        if expanded:
            value['dau_slot_memory'] = serving.SLOT_EXPANDED
    if lease['costfn_task_id'] in cloud.DAU_DIVERSE_TASKS:
        import dau_sustain_workload as wl
        value['dau_diverse_readers'] = wl.DIVERSE_READERS
        if lease.get('dau_peak_only') is True:
            value['dau_peak_only'] = True
        shell = root / DIVERSE_SHELL
        if not shell.is_file() and require_shell:
            raise ValueError('the banked 900-reader shell is required before timed diverse admission')
        if shell.is_file():
            stored = read(shell)
            if (stored['population'] != wl.DIVERSE_READERS or stored['seal_sha256'] != SEAL
                    or stored['source'] != diverse_shell_source(root, sha) or stored['host'] != lease['droplet_id']):
                raise ValueError('diverse shell does not bind this sealed copy, source and host')
            value['dau_diverse_shell'] = digest(shell)
            if value.get('dau_peak_only'):
                if (stored['fanout_extension_sha256'] != digest(root / fanout_extension.RECEIPT)
                        or stored['bundle_sha256'] != digest(root / DIVERSE_BUNDLE)):
                    raise ValueError('900-reader fanout or serving bundle changed after preparation')
                value['dau_fanout_extension'] = stored['fanout_extension_sha256']
    serving.headroom_enabled(value)
    run.admission_gate(value)
    run.diverse_host_admission(value)
    save(root / 'admission.json', value)
    modern.operation(root)
    return value


def census(root, session, before, *, verified_refresh=0):
    counts = run.store_counts(session)
    frozen = read(root / 'dau-diverse-reader-census.json')
    manifest = read(root / 'input/manifest.json')
    query = readers.census_sql(manifest['origin'], manifest['provider'])
    expected = [dict(row, events=row['events'] + verified_refresh) for row in before['counts']]
    if query != frozen['sql'] or counts != expected:
        raise ValueError('restored store native counts or census predicate differ')
    rows, identity = session.rows('dau_prepared_replay_census', query, setup_seconds=600)
    native = session.native(identity)
    if (native['query_id'], native['type'], int(native['exception_code'])) != (identity, 'QueryFinish', 0):
        raise ValueError('restored reader census has no exact native finish')
    selected = read(root / 'dau-diverse-reader-selection.json')['readers']
    census_hash = hashlib.sha256(json.dumps(rows, sort_keys=True).encode()).hexdigest()
    if rows != frozen['rows'] or readers.selection(rows) != selected or census_hash != before['census_sha256']:
        raise ValueError('restored census or frozen selected readers changed')
    return dict(counts=counts, hash=census_hash, qualifying=len(rows), selected=len(selected), native=native)


def bind(root, lease, guest, original, cert, approval):
    seal_file = root / 'dau-prepared-snapshot-seal.json'
    if digest(seal_file) != SEAL:
        raise ValueError('expected exact sealed prepared snapshot')
    seal = read(seal_file)
    for name, key in [('dau-cell-bundle.json', 'cell_bundle_sha256'),
                      ('dau-diverse-reader-selection.json', 'selection_sha256'),
                      ('dau-reader-oracles/oracle-index.json', 'oracle_index_sha256')]:
        if digest(root / name) != seal[key]:
            raise ValueError('prepared shell contains a modified sealed input: ' + name)
    session = modern.Session(root)
    run.verify_envelope(root)
    cert_generation = cert['canonical_generation']
    generation, _ = certificates.counts.generation(session)
    composition = read(root / 'composition-proof.json')
    bundle = read(root / 'dau-cell-bundle.json')
    if (cert['droplet_id'] != ORIGINAL_HOST or generation != cert_generation
            or composition['droplet_id'] != ORIGINAL_HOST or bundle['host_id'] != ORIGINAL_HOST
            or parts.parts(session, 'engagement_documents')[0] != composition['copy_parts_sha256']
            or any(parts.parts(session, name)[0] != expected for name, expected in composition['immutable_parts'].items())
            or scope.tally_parts(session)[0] != bundle['scope_proof']['parts_sha256']):
        raise ValueError('restore does not match the sealed canonical and derived part identities')
    before = read(root / 'dau-snapshot-identity-before.json')
    if before['host'] != ORIGINAL_HOST or before['seal_sha256'] != SEAL:
        raise ValueError('original native identity is not bound to the seal')
    refresh = 0
    if approval.get('dau_defer_stdout') is True and not approval.get('dau_api_log_writer'):
        import dau_slot_refresh

        refresh = dau_slot_refresh.rebind(root, session, live.private_packets(root), before)
    actual = census(root, session, before, verified_refresh=refresh)
    save(root / 'dau-prepared-replay-census.json', actual)
    provenance = dict(kind='SEALED_SNAPSHOT_SAME_GENERATION_HOST_REBIND', original_host=ORIGINAL_HOST,
        snapshot_id=cloud.PREPARED_DAU, seal_sha256=SEAL, cached_values_rebuilt=False, scope_keys_rewritten=False)
    # Re-derive only host-bound runtime metadata, not query state or store rows.
    for path in certificates.receipt_paths(root).values():
        shutil.copyfile(original / path.relative_to(root), path)
    certificates.bind(root, session, generation, provenance)
    certificates.verify(root)
    for name in ('profile-ordinary.json', 'profile-fixture.json'):
        profile = read(original / name)
        if profile['droplet_id'] != ORIGINAL_HOST:
            raise ValueError('source profile was not bound to the sealed host')
        save(root / name, dict(profile, droplet_id=session.host_id))
    replay_comp = root / 'dau-replay-composition.json'
    replay_bundle = root / 'dau-replay-cell-bundle.json'
    save(replay_comp, dict(composition, droplet_id=session.host_id))
    save(replay_bundle, dict(bundle, host_id=session.host_id, task_id=approval['costfn_task_id'],
        run_id=str(uuid.uuid5(uuid.NAMESPACE_URL, f'{approval["costfn_task_id"]}:{session.host_id}'))))
    kind = 'create_from_portable' if cloud.portable_replay(lease) else 'create_from_snapshot'
    save(root / 'dau-prepared-snapshot-restore.json', dict(host=session.host_id,
        snapshot_id=cloud.PREPARED_DAU, restore_action_id=lease['create_action_id'], restore_action_status='completed',
        restore_action_type=kind, portable_export_sha256=lease.get('export_sha256'),
        effective_profile=serving.HEADROOM, seal_sha256=SEAL,
        canonical_counts_before=before['counts'], canonical_counts_after=actual['counts'], census_match=True,
        census_sha256=actual['hash'], guest=guest, replay_bundle_sha256=digest(replay_bundle),
        replay_composition_sha256=digest(replay_comp)))


def diverse_prepare(root, lease):
    """Derive and bank the 900 distinct-reader shell on the verified copy.

    The sealed 150 shell is re-proven first and stays byte-identical; every
    900 artifact is receipted against it (DAU-DIVERSE-900.md). Untimed.
    """
    if lease.get('costfn_task_id') not in cloud.DAU_DIVERSE_TASKS:
        raise ValueError('distinct-reader shell preparation requires its exact lease')
    marker = root / DIVERSE_PREPARE_MARKER
    src = Path(__file__).resolve().parents[3]
    sha = subprocess.check_output(['git', '-C', str(src), 'rev-parse', 'HEAD'], text=True).strip()
    subprocess.run(['git', '-C', str(src), 'diff', '--quiet', 'HEAD'], check=True)
    if marker.is_file():
        stored = read(marker)
        if (stored['status'], stored['source'], stored['shell_sha256']) != (
                'COMPLETED', sha, digest(root / DIVERSE_SHELL)):
            raise ValueError('banked 900 shell preparation does not match this source')
        return stored
    guest = deadline_guard(lease, root, stage='scope')
    modern.install_sessions()
    original, cert = initial_receipts(root)
    shape = cloud.sizing(lease)
    profile = shape.profile if shape else serving.EIGHT
    approval = admission(root, lease, original, profile, require_shell=False)
    if not (root / 'dau-prepared-snapshot-restore.json').exists():
        bind(root, lease, guest, original, cert, approval)
    session = modern.Session(root)
    import dau_sustain_reference as reference
    import dau_sustain_cell_policy as policy
    import dau_sustain_workload as wl
    deadline_guard(lease, root, stage='scope')
    selection = readers.freeze(root, session, count=wl.DIVERSE_READERS, selection_name=DIVERSE_SELECTION)
    if selection['outcome'] != 'SELECTED' or len(selection['readers']) != wl.DIVERSE_READERS:
        raise ValueError('distinct-reader census cannot supply the admitted population')
    if approval.get('dau_peak_only'):
        fanout_extension.prepare(root, session, root / DIVERSE_SELECTION)
    settled = read(root / 'billboards/setup.json')
    session.env['DAU_ORACLE_BATCH_UNTIMED'] = '1'
    try:
        index = reference.prepare(root, session, settled, directory=DIVERSE_ORACLES, selection_name=DIVERSE_SELECTION)
    finally:
        session.env.pop('DAU_ORACLE_BATCH_UNTIMED', None)
    proof = scope.prepare(root, session, index, directory=DIVERSE_SCOPES, source_directory=DIVERSE_ORACLES,
        prior_proof_directory='dau-scopes', task_setup='task-setup/' + DIVERSE_SCOPES)
    writers = policy.writer_population(root, session, selection, pool_name=DIVERSE_WRITER_POOL)
    policy.validate(approval, proof, writers)
    run_id = str(uuid.uuid5(uuid.NAMESPACE_URL, f'{lease["costfn_task_id"]}:{session.host_id}:diverse900'))
    writer_slot_cap = sum(p['duration_s'] for p in wl.PHASES if p['duration_s']) + 1800
    value = dict(host_id=session.host_id, task_id=lease['costfn_task_id'], run_id=run_id,
        writer_slot_cap=writer_slot_cap, scope_proof=proof, writers=writers)
    bundle_path = root / DIVERSE_BUNDLE
    if bundle_path.exists() and read(bundle_path) != value:
        raise ValueError('retained 900 cell bundle differs from the current validated preparation')
    if not bundle_path.exists():
        save(bundle_path, value)
    shell = dict(population=wl.DIVERSE_READERS, host=session.host_id, task=lease['costfn_task_id'], source=sha,
        seal_sha256=SEAL, census_receipt_sha256=digest(root / 'dau-prepared-replay-census.json'),
        selection_sha256=digest(root / DIVERSE_SELECTION),
        oracle_index_sha256=digest(root / DIVERSE_ORACLES / 'oracle-index.json'),
        proof_sha256=digest(root / DIVERSE_SCOPES / 'proof.json'),
        bundle_sha256=digest(root / DIVERSE_BUNDLE),
        writer_pool_sha256=digest(root / DIVERSE_WRITER_POOL),
        **({'fanout_extension_sha256': digest(root / fanout_extension.RECEIPT)}
            if approval.get('dau_peak_only') else {}),
        sealed_150=dict(selection=digest(root / 'dau-diverse-reader-selection.json'),
            oracle_index=digest(root / 'dau-reader-oracles/oracle-index.json'),
            cell_bundle=digest(root / 'dau-cell-bundle.json'),
            seal=digest(root / 'dau-prepared-snapshot-seal.json')),
        reused_scopes=proof.get('prior_proof', {}).get('reused_scopes'),
        created_utc=datetime.now(UTC).isoformat())
    shell_path = root / DIVERSE_SHELL
    if shell_path.exists():
        previous = read(shell_path)
        if ({k: v for k, v in previous.items() if k != 'created_utc'}
                != {k: v for k, v in shell.items() if k != 'created_utc'}):
            raise ValueError('retained 900 shell manifest differs from the current validated preparation')
        shell = previous
    else:
        save(shell_path, shell)
    admission(root, lease, original, profile, require_shell=True)
    stored = dict(status='COMPLETED', source=sha, shell_sha256=digest(root / DIVERSE_SHELL),
        finished_utc=datetime.now(UTC).isoformat())
    save(marker, stored)
    print('[dau-diverse-900] shell banked', json.dumps(dict(
        selection=shell['selection_sha256'][:16], oracle_index=shell['oracle_index_sha256'][:16],
        proof=shell['proof_sha256'][:16], reused_scopes=shell['reused_scopes'])), flush=True)
    return stored


def run_stage(root, lease, mode):
    guest = deadline_guard(lease, root)
    modern.install_sessions()
    original, cert = initial_receipts(root)
    marks = root / 'dau-profile-complete.json'
    prediction_file = root / 'dau-8x16-prediction.json'
    if mode == 'profile':
        if marks.exists():
            raise ValueError('profile already banked')
        approval = admission(root, lease, original, serving.HEADROOM)
        if not (root / 'dau-prepared-snapshot-restore.json').exists():
            bind(root, lease, guest, original, cert, approval)
    else:
        if read(marks)['prediction_sha256'] != digest(prediction_file):
            raise ValueError('banked Stage 1 prediction is required before calibration')
        admission(root, lease, original, serving.EIGHT)
    session = modern.Session(root)
    disk = live.engine_disk(session)
    try:
        result = asyncio.run(live.run(root,
            sample_debt=lambda current, phase, pending: live.resource_debt(current, phase, pending, disk),
            verify_storage=lambda path, output: live.storage_probe(path, output, disk),
            verify_delivery_stability=live.append_only_audit,
            profile_reads=profiling.profile if mode == 'profile' else None))
        if mode == 'profile':
            save(marks, dict(prediction_sha256=digest(prediction_file), banked_utc=datetime.now(UTC).isoformat()))
            print(json.dumps(result['prediction']), flush=True)
        else:
            print(result['status'], flush=True)
    finally:
        cells.stop(root)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=('profile', 'calibrate', 'form-cache', 'diverse-prepare'))
    parser.add_argument('root', type=Path)
    parser.add_argument('lease', type=Path)
    parser.add_argument('--batch-candidates', action='store_true')
    parser.add_argument('--repair-oracle-binding', action='store_true')
    parser.add_argument('--sizing-preflight-only', action='store_true')
    args = parser.parse_args()
    if args.sizing_preflight_only and args.mode != 'form-cache':
        parser.error('--sizing-preflight-only requires form-cache mode')
    if args.mode == 'form-cache':
        from dau_form_replay import run_form_replay

        run_form_replay(args.root.resolve(), read(args.lease), batch_candidates=args.batch_candidates,
            repair_oracle_binding=args.repair_oracle_binding, sizing_preflight_only=args.sizing_preflight_only)
    elif args.mode == 'diverse-prepare':
        if args.batch_candidates:
            parser.error('--batch-candidates requires form-cache mode')
        diverse_prepare(args.root.resolve(), read(args.lease))
    else:
        if args.batch_candidates:
            parser.error('--batch-candidates requires form-cache mode')
        run_stage(args.root.resolve(), read(args.lease), args.mode)
