"""Run the sealed form-cache experiment in gate order, with no rebuild."""
import asyncio
from collections import Counter
from datetime import UTC, datetime
import json
from pathlib import Path
import re
from statistics import mean, median
import subprocess

from arm_f_native import save
from costfn_task import digest, read
import arm_f_cloud as cloud
import dau_prepared_replay as restore
import dau_reader_cpu_profile as profiling
import dau_serving_bundle as serving
from dau_shared_cache import TAG, SharedCache
import dau_sustain_live as live
import dau_sustain_native_audit as native
import dau_sustain_workload as wl
import dau_windowed_verify as windowed
from dau_direct_tallies import enabled as direct_tallies
import engagement_cells as cells
import engagement_modern as modern


def at():
    return datetime.now(UTC)


def metrics(http, samples):
    totals = Counter()
    for row in samples:
        for request in row['request_ids']:
            totals.update(http.observation(request).get('dau_derived_cache', {}))
    return dict(sorted(totals.items()))


def summarize(rows):
    return dict(reads=len(rows), main_cpu_s=mean(row['main_cpu_s'] for row in rows),
        followups_cpu_s=mean(row['followups_cpu_s'] for row in rows),
        isolated_total_cpu_s=mean(row['main_cpu_s'] + row['followups_cpu_s'] for row in rows),
        median_main_compile_resolution_ms=median(row['requests'][0]['phases_ms']['compile'] for row in rows),
        cache=dict(sum((Counter(r.get('dau_derived_cache') or {})
            for row in rows for r in row['requests']), Counter())))


def cache_state(output):
    path = output.parent / 'fanout-state/dau-derived-cache.sqlite3'
    approval = read(output.parent / 'admission.json')
    if approval.get('dau_valkey_cache') is True:
        from dau_valkey_cache import ValkeyCache

        if path.exists():
            raise ValueError('unexpected SQLite cache in the Valkey cell')
        cache = ValkeyCache('/opt/dau-valkey/cache.sock')
        try:
            return cache.state()
        finally:
            cache.client.close()
    if approval.get('dau_no_app_cache') is True:
        if path.exists():
            raise ValueError('cache-off cell unexpectedly initialized shared SQLite')
        return dict(segments=[], disabled=True)
    if not path.is_file():
        raise ValueError('treated processes did not create a shared store')
    return SharedCache(path, initialize=False).state()


async def candidate_comparison(root, driver, session, packets):
    """Banked in a discardable cell: the timed distinct cell must start fresh."""
    if not session.operation.get('dau_candidate_batch'):
        return None
    treated = await candidate_point(driver, session, packets, 'batched')
    baseline = read(root / 'dau-serial-candidate-control.json')
    if treated['source'] != baseline['source'] or treated['page_sha256'] != baseline['page_sha256']:
        raise ValueError('candidate comparison requires a matched exact response and source')
    value = dict(baseline=baseline, treatment=treated,
        fewer_calls=treated['candidate_calls'] < baseline['candidate_calls'],
        no_scan_growth=treated['candidate_bytes'] <= baseline['candidate_bytes']
            and treated['candidate_rows'] <= baseline['candidate_rows'])
    save(root / 'dau-candidate-comparison.json', value)
    if not treated['initial_batches'] or not value['fewer_calls'] or not value['no_scan_growth']:
        raise ValueError('candidate transport did not reduce calls at the matched native scan bound')
    return value


async def parity_gate(root, output, driver, _readers, _workers, session, packets):
    await windowed.verify(root, session, driver.http, packets, driver.reader_tokens, None, output)
    path = output / 'preparation-oracle-parity.json'
    gate = read(path)
    state = cache_state(output)
    population = len(packets)
    direct = direct_tallies(session.operation)
    if (gate['readers'] != population or gate['exact_ordered_parity'] != 'PASS'
            or not (direct or state['segments'] or state.get('disabled'))
            or population not in (wl.READERS, wl.DIVERSE_READERS)):
        raise ValueError('all-reader parity and admitted cache configuration are required')
    observations = metrics(driver.http, gate['verified'])
    if session.operation.get('dau_sizing_arm') and not direct:
        raise ValueError('sizing parity requires explicit direct-tally reads')
    receipts = []
    if direct:
        request_ids = [identity for item in gate['verified'] for identity in item['request_ids']]
        if len(request_ids) != population * 4 or len(set(request_ids)) != len(request_ids):
            raise ValueError('direct tally needs four distinct HTTP receipts per reader')
        for offset in range(0, len(request_ids), 64):
            label = f'direct-tally-parity-{offset:04d}'
            await asyncio.to_thread(driver.http.native, request_ids[offset:offset + 64], label)
            receipts.append(digest(driver.http.output / (label + '-native.json')))
    if state.get('disabled') and observations:
        raise ValueError('cache-off reader reported cache events')
    if not direct and not state.get('disabled') and not any(key.startswith('form:') and key.endswith(':hit') for key in observations):
        raise ValueError('parity did not use a shared compiled form')
    # The distinct-reader timed cell must start segment-free, so its candidate
    # proof is banked in this discardable parity cell; the sealed 150 flow
    # keeps comparing inside its workload cell.
    comparison = await candidate_comparison(root, driver, session, packets) if population == wl.DIVERSE_READERS and not direct else None
    save(root / 'dau-cached-reader-gate.json', dict(status='PASS', parity_sha256=digest(path),
        oracle_index=gate['oracle_index'], gate=gate, counters=observations, cache=cache_state(output),
        direct_tallies=direct, direct_native_receipts=receipts,
        candidate_comparison=digest(root / 'dau-candidate-comparison.json') if comparison else None))
    return False


async def refresh_gate(root, output, driver, _readers, _workers, session, packets):
    await windowed.verify(root, session, driver.http, packets, driver.reader_tokens, None, output)
    return False


async def warm(batch, http, packets, tokens, expected):
    result = []
    # Offer only one feed per worker in each batch, with every reader on the
    # same worker as in calibration. Complete each pair before advancing.
    for _ in range(2):
        values = await asyncio.gather(*(windowed.fetch(http, tokens[actor['reader']], actor) for actor in batch),
            return_exceptions=True)
        for actor, page in zip(batch, values, strict=True):
            if isinstance(page, BaseException):
                raise page
            index = actor['index']
            windowed.exact(page, packets[index], expected[index])
            result.append(dict(index=index, request_ids=page['request_ids']))
    return result


def expected_views(gate):
    rows = {}
    for item in gate['verified']:
        index = str(item['reader_index'])
        rows[index] = item['independent_canonical_views']['rows'][index]
    bookend = dict(rows=rows)
    return native.settled_views(bookend, bookend, at(), append_only_verified=True)


async def workload_gate(root, output, driver, readers, workers, session, packets):
    gate = read(root / 'dau-cached-reader-gate.json')
    if (gate['status'] != 'PASS' or gate['gate']['readers'] != 150
            or read(root / 'dau-cache-stage-parity.json')['source'] != session.operation['hybrid_k20_source_commit']
            or gate['oracle_index'] != digest(root / 'dau-reader-oracles/oracle-index.json')):
        raise ValueError('exact all-reader treatment proof is required before profiling')
    if cache_state(output)['segments']:
        raise ValueError('cold profile requires new processes and a fresh derived cache')
    cold = await profiling.isolated(output, driver, readers, workers, label='cold')
    cold_cache = cache_state(output)
    wanted = expected_views(gate['gate'])
    records = []
    for start in range(0, len(readers), 8):
        records.extend(await warm(readers[start:start+8], driver.http, packets, driver.reader_tokens, wanted))
        save(output / 'dau-cache-warm-progress.json', dict(complete=len(records), expected=300))
    if len(records) != 300:
        raise ValueError('all 150 readers must warm twice in their calibrated workers')
    now = at()
    # The earlier oracle and the warm outputs are comparable only if no
    # intervening insert or mutation changed the canonical delivery input.
    start = datetime.fromisoformat(read(root / 'dau-cache-stage-parity.json')['started_utc'])
    await asyncio.to_thread(live.verify_no_reader_delivery_writes, session, output, 'since-parity', start)
    if not await asyncio.to_thread(live.append_only_audit, session, output, start, now):
        raise ValueError('delivery bookends disallow warmup comparisons after source mutation')
    save(output / 'dau-cache-warmed.json', dict(completed=300, unique_readers=150,
        counters=metrics(driver.http, records), cache=cache_state(output)))
    if session.operation.get('dau_candidate_batch'):
        treated = await candidate_point(driver, session, packets, 'batched')
        baseline = read(root / 'dau-serial-candidate-control.json')
        if treated['source'] != baseline['source'] or treated['page_sha256'] != baseline['page_sha256']:
            raise ValueError('candidate comparison requires a matched exact response and source')
        value = dict(baseline=baseline, treatment=treated,
            fewer_calls=treated['candidate_calls'] < baseline['candidate_calls'],
            no_scan_growth=treated['candidate_bytes'] <= baseline['candidate_bytes']
                and treated['candidate_rows'] <= baseline['candidate_rows'])
        save(root / 'dau-candidate-comparison.json', value)
        if not treated['initial_batches'] or not value['fewer_calls'] or not value['no_scan_growth']:
            raise ValueError('candidate transport did not reduce calls at the matched native scan bound')
    result = await profiling.profile(root, output, driver, readers, workers, filename='dau-cache-warm-profile.json')
    paths = sorted((output / 'responses').glob('CAL-*.json'))
    receipts = [read(path) for path in paths]
    if len(receipts) != 60:
        raise ValueError('light profile response custody incomplete')
    private = output / 'cpu-light-responses'
    private.mkdir(mode=0o700)
    for path in paths:
        path.rename(private / path.name)
    seal = root / 'dau-cache-prediction.json'
    value = dict(status='SEALED_BEFORE_CALIBRATION', sealed_utc=at().isoformat(),
        source=session.operation['hybrid_k20_source_commit'],
        parity_sha256=digest(root / 'dau-cached-reader-gate.json'),
        warmup_sha256=digest(output / 'dau-cache-warmed.json'),
        cold=dict(**summarize(cold), size=cold_cache),
        warm=dict(**summarize(result['isolated']), light=result['light'],
            light_cache=metrics(driver.http, receipts), size=cache_state(output)), prediction=result['prediction'])
    save(seal, value)
    save(root / 'dau-cache-prediction-seal.json', dict(sha256=digest(seal), sealed_utc=value['sealed_utc']))
    print('[dau-form-cache] sealed prediction', digest(seal), json.dumps(value['prediction']), flush=True)
    return True


async def diverse_gate(root, output, driver, readers, workers, session, packets):
    """The distinct-reader timed gate: prove parity, keep the cache fresh,
    then let the first burst reads warm the shared forms naturally. No bulk
    per-reader warm-up and no profile offers in this cell."""
    path = root / 'dau-cached-reader-gate.json'
    gate = read(path)
    stage = read(root / 'dau-cache-stage-parity.json')
    repair = root / restore.DIVERSE_RECEIPT_REPAIR
    expected_index = digest(root / restore.DIVERSE_ORACLES / 'oracle-index.json')
    source = session.operation['hybrid_k20_source_commit']
    if repair.is_file():
        value = read(repair)
        if (value['executing_source'], value['original_source'], value['original_gate_sha256'],
                value['correct_oracle_index']) != (source, stage['source'], digest(path), expected_index):
            raise ValueError('bound original parity evidence changed')
        gate = dict(gate, oracle_index=value['correct_oracle_index'])
        source = value['original_source']
    population = len(packets)
    if (gate['status'] != 'PASS' or gate['gate']['readers'] != population
            or stage['source'] != source or gate['oracle_index'] != expected_index
            or gate.get('direct_tallies', False) != direct_tallies(session.operation)):
        raise ValueError('exact all-reader distinct treatment proof is required before the timed window')
    if session.operation.get('dau_candidate_batch'):
        if (gate.get('candidate_comparison') is None
                or gate['candidate_comparison'] != digest(root / 'dau-candidate-comparison.json')):
            raise ValueError('the banked candidate comparison must bind the timed distinct gate')
    state = cache_state(output)
    if state.get('disabled') or state['segments']:
        raise ValueError('the distinct timed window starts from the initialized segment-free derived cache')
    now = at()
    # The parity cell's fetches are delivery-dedupe only; the timed cell may
    # not add reader-delivery rows before or during its windows.
    start = datetime.fromisoformat(read(root / 'dau-cache-stage-parity.json')['started_utc'])
    await asyncio.to_thread(live.verify_no_reader_delivery_writes, session, output, 'since-parity', start)
    if not await asyncio.to_thread(live.append_only_audit, session, output, start, now):
        raise ValueError('delivery bookends disallow the distinct timed window after source mutation')
    save(output / 'dau-diverse-gate.json', dict(status='PASS', population=population,
        parity_sha256=digest(root / 'dau-cached-reader-gate.json'),
        oracle_receipt_repair_sha256=digest(repair) if repair.is_file() else None,
        candidate_comparison=gate.get('candidate_comparison'), cache=state,
        warmed_unique_readers=0))
    print('[dau-diverse-900] timed gate PASS: fresh cache, zero warmed burst readers', flush=True)
    return True


async def identity_only(*unused):
    return False


async def candidate_point(driver, session, packets, label):
    from dau_candidate_profile import profile

    packet = packets[0]
    actor = packet['profile']
    token = driver.reader_tokens[actor['reader']]
    for _ in range(2):
        await windowed.fetch(driver.http, token, actor)
    sample = await windowed.fetch(driver.http, token, actor)
    _, expected = await asyncio.to_thread(windowed.views, session, {0: packet}, label + '_candidate')
    windowed.exact(sample, packet, expected[0])
    return await asyncio.to_thread(profile, driver.http, sample, label)


async def candidate_control(root, _output, driver, _readers, _workers, session, packets):
    result = await candidate_point(driver, session, packets, 'serial')
    if result['initial_batches'] or not result['candidate_calls']:
        raise ValueError('serial candidate control must use individual ClickHouse seeks')
    save(root / 'dau-serial-candidate-control.json', result)
    return False


def recover_cache_write_defect(root, source):
    """Only the archived derived-cache lock failure can reopen calibration."""
    marker = root / 'dau-cache-repair-admission.json'
    consumed = root / 'dau-cache-repair-used.json'
    active = root / 'cells/dau-sustain'
    output = active / 'live'
    if not marker.is_file() or consumed.exists():
        raise ValueError('submitted calibration is not replayable')
    permit = read(marker)
    report = root / 'dau-cache-stage-workload.json'
    state = read(report)
    reads = [json.loads(line) for line in (output / 'reads.jsonl').read_text().splitlines()]
    settled = read(output / 'calibration.json')['counts']
    failures = [path for path in (active / 'fanout-state/read-workers').glob('*/failures/*.json')
        if digest(path) == permit['failure_sha256']]
    if (source != permit['successor_source'] or state['source'] == source
            or digest(report) != permit['stop_sha256'] or state['status'] != 'CALIBRATION_STOP'
            or not re.fullmatch('[0-9a-f]{64}', permit['offhost_archive_sha256'])
            or len(failures) != 1 or len(reads) != settled['finished'] or settled['finished'] != settled['offered']
            or any(row['phase'] not in ('CAL', 'CAL-BURST') for row in reads)
            or any((output / name).exists() for name in ('raw-views-before.json', 'storage.json', 'live-receipt.json'))
            or any((output / 'publication-acks').iterdir())):
        raise ValueError('archived same-lease cache repair requires fully drained calibration only')
    failure = read(failures[0])
    if (failure['failure_class'] != 'OperationalError' or failure['failure_message'] != 'database is locked'
            or 'dau_shared_cache.py' not in failure['failure_traceback']):
        raise ValueError('only the known derived-cache write defect is repairable')
    if read(output / 'writer-only-calibration.json')['counts'] != [{'inserts': 0, 'rows': 0}]:
        raise ValueError('attempt changed the frozen delivery fixture')
    from dau_sustain_scope_transport import connect

    with connect(modern.Session(root)) as session:
        rows, identity = session.rows('dau_cache_repair_quiescent',
            'SELECT count() AS n FROM system.processes WHERE query_id!=currentQueryID()')
        native.native_finish(session, identity)
    if int(rows[0]['n']):
        raise ValueError('prior native work is still active')
    archived = active.with_name('dau-sustain-archived-cache-lock-stop')
    if archived.exists():
        raise ValueError('original cache-lock stop already archived')
    active.rename(archived)
    save(consumed, dict(**permit, archived_cell=archived.name, applied_utc=at().isoformat()))


def recover_slot_receipts(root, source):
    """Re-enter only an archived, fully settled read-only diagnostic."""
    permit = read(root / 'dau-slot-receipt-batch-admission.json')
    used = root / 'dau-slot-receipt-batch-used.json'
    active = root / 'cells/dau-sustain'
    output = active / 'live'
    stop = root / 'dau-cache-stage-workload.json'
    summary = output / 'slot-ledger-summary.json'
    boundary = read(output / 'calibration.json')['counts']
    if (used.exists() or permit['successor_source'] != source or read(stop)['source'] == source
            or read(stop)['status'] != 'CALIBRATION_STOP' or permit['stop_sha256'] != digest(stop)
            or permit['ledger_sha256'] != digest(summary) or permit['receipt_writer_stack_samples'] <= 0
            or not all(re.fullmatch('[0-9a-f]{64}', permit[name]) for name in ('private_sha256', 'native_sha256'))
            or boundary['offered'] != boundary['finished'] or boundary['finished'] != boundary['completed']
            or read(output / 'writer-only-calibration.json')['counts'] != [{'inserts': 0, 'rows': 0}]
            or any((output / name).exists() for name in ('storage.json', 'raw-views-before.json', 'live-receipt.json'))
            or any((output / 'publication-acks').iterdir())):
        raise ValueError('same-host receipt batching requires proved, archived read-only calibration')
    from dau_sustain_scope_transport import connect

    with connect(modern.Session(root)) as session:
        rows, identity = session.rows('dau_receipt_batch_quiescent',
            'SELECT count() AS n FROM system.processes WHERE query_id!=currentQueryID()')
        native.native_finish(session, identity)
    if int(rows[0]['n']):
        raise ValueError('submitted native work remains live')
    archived = active.with_name('dau-sustain-archived-per-statement-receipts')
    if archived.exists():
        raise ValueError('old diagnostic was already archived')
    active.rename(archived)
    save(used, dict(**permit, archived_cell=archived.name, applied_utc=at().isoformat()))


def repair_distinct_oracle_binding(root, lease, source):
    """Adopt only the stopped 4 December pretraffic receipt-label repair."""
    original = '153ecabf5024f3ca36c26523de6c9f5cef04b310'
    path = root / restore.DIVERSE_RECEIPT_REPAIR
    active = root / 'cells/dau-sustain/live'
    shell = read(root / restore.DIVERSE_SHELL)
    gate_path = root / 'dau-cached-reader-gate.json'
    gate = read(gate_path)
    parity = read(root / 'dau-cache-stage-parity.json')
    stopped = read(root / 'dau-cache-stage-workload.json')
    index = digest(root / restore.DIVERSE_ORACLES / 'oracle-index.json')
    if (path.exists() or lease.get('droplet_id') != 626237680 or lease.get('dau_peak_only') is not True
            or shell['source'] != original or parity['source'] != original or stopped['source'] != original
            or parity['status'] != 'COMPLETED' or stopped['status'] != 'REFUSED'
            or stopped['failure_class'] != 'ValueError' or (active / 'reads.jsonl').exists()
            or any((active / 'responses').glob('*.json')) or gate['status'] != 'PASS'
            or gate['gate']['exact_ordered_parity'] != 'PASS' or gate['gate']['readers'] != wl.DIVERSE_READERS
            or [row['reader_index'] for row in gate['gate']['verified']] != list(range(wl.DIVERSE_READERS))
            or gate['oracle_index'] != digest(root / 'dau-reader-oracles/oracle-index.json')
            or gate['gate']['oracle_index'] != gate['oracle_index'] or shell['oracle_index_sha256'] != index):
        raise ValueError('only the original pretraffic 900-reader oracle receipt-label stop is repairable')
    # The archived PASS file must be the exact backing record, not a claim
    # assembled from an incomplete progress file.
    matches = [p for p in root.glob('cells/dau-sustain-refused-calibration-*/live/preparation-oracle-parity.json')
        if digest(p) == gate['parity_sha256']]
    if len(matches) != 1 or read(matches[0]) != gate['gate']:
        raise ValueError('original 900-reader parity evidence has no matching archived file')
    save(path, dict(original_source=original, executing_source=source,
        shell_sha256=digest(root / restore.DIVERSE_SHELL), original_gate_sha256=digest(gate_path),
        original_stop_sha256=digest(root / 'dau-cache-stage-workload.json'), correct_oracle_index=index,
        native_replay=False, previous_timed_offers=0))


def run_form_replay(root, lease, *, batch_candidates=False, repair_oracle_binding=False, sizing_preflight_only=False):
    from dau_sizing import require_preflight_only

    preflight = require_preflight_only(lease, sizing_preflight_only)
    if preflight and (batch_candidates or repair_oracle_binding):
        raise ValueError('direct-tally preflight does not use candidate batching or receipt replay')
    if (lease.get('costfn_task_id') not in (cloud.DAU_CACHE_TASK, cloud.DAU_PORTABLE64_TASK, *cloud.DAU_LEDGER_TASKS)
            or lease.get('cancelled') or lease.get('cleanup_verified')):
        raise ValueError('current shared-form experiment admission required')
    diverse = lease.get('costfn_task_id') in cloud.DAU_DIVERSE_TASKS
    shape = cloud.sizing(lease)
    profile = shape.profile if shape else serving.SIXTEEN if lease.get('dau_reader_scale') is True else serving.EIGHT
    if lease.get('slot_comparison') is not None:
        profile = {'control': serving.EIGHT, 'treatment': serving.EIGHT32, 'expanded': serving.EIGHT32}.get(lease.get('slot_arm'))
        if profile is None or not batch_candidates:
            raise ValueError('slot comparison requires a named arm and the banked candidate treatment')
    guest = restore.deadline_guard(lease, root, stage='workload')
    modern.install_sessions()
    original, cert = restore.initial_receipts(root)
    source = subprocess.check_output(['git', '-C', str(Path(__file__).resolve().parents[3]), 'rev-parse', 'HEAD'],
        text=True).strip()
    if repair_oracle_binding:
        repair_distinct_oracle_binding(root, lease, source)
    if diverse:
        prepared = read(root / restore.DIVERSE_PREPARE_MARKER)
        if (prepared['status'] != 'COMPLETED' or prepared['source'] != restore.diverse_shell_source(root, source)
                or prepared['shell_sha256'] != digest(root / restore.DIVERSE_SHELL)):
            raise ValueError('the banked 900-reader shell must match this source before timed stages')
    batch_repair = lease.get('slot_receipt_batch') is True
    no_cache = lease.get('costfn_task_id') == cloud.DAU_CAPPED_TASK and lease.get('cache_arm') == 'off'
    if no_cache and not (root / 'dau-cache-pair-on-custody.json').is_file():
        raise ValueError('off arm needs the separately verified and preserved on arm')
    if batch_repair and lease.get('costfn_task_id') != cloud.DAU_ATL_LEDGER_TASK:
        raise ValueError('receipt batching is scoped to the Atlanta diagnostic')
    if (root / 'cells/dau-sustain/live/reads.jsonl').exists():
        if batch_repair:
            recover_slot_receipts(root, source)
        else:
            recover_cache_write_defect(root, source)
    stages = [('restore', identity_only), *([('candidate-control', candidate_control)] if batch_candidates else []),
        ('parity', parity_gate), ('workload', diverse_gate if diverse else workload_gate)]
    ledger = lease.get('costfn_task_id') in cloud.DAU_LEDGER_TASKS
    if preflight:
        stages = [('restore', refresh_gate), ('parity', parity_gate)]
    elif ledger:
        if not batch_candidates:
            raise ValueError('the ledger requires the banked candidate batch')
        stages[0] = ('restore', refresh_gate)
        if batch_repair:
            if not (root / 'dau-slot-receipt-batch-used.json').is_file():
                raise ValueError('verified per-statement receipt stop must be archived before changing it')
            stages = stages[1:]
    for name, callback in stages:
        if repair_oracle_binding and name != 'workload':
            continue
        marker = root / ('dau-cache-stage-' + name + '.json')
        previous = read(marker) if marker.exists() else None
        if (previous and previous['status'] == 'COMPLETED' and previous['source'] == source
                and previous.get('batch_candidates', False) == batch_candidates):
            continue
        restore.deadline_guard(lease, root, stage=name)
        if ledger and name != 'restore' and not (root / 'dau-delivery-refresh.json').is_file():
            raise ValueError('timed work requires native exact delivery refresh evidence')
        approval = restore.admission(root, lease, original, profile, query_cache=None if no_cache or (name == 'restore' and not ledger) else TAG,
            candidate_batch=batch_candidates and (name in ('parity', 'workload') or (ledger and name == 'restore')))
        if shape:
            from dau_valkey_cache import Connection

            client = Connection('/opt/dau-valkey/cache.sock')
            try:
                if (client.command('FLUSHDB', 'SYNC') != b'OK' or client.command('CONFIG', 'RESETSTAT') != b'OK'
                        or client.command('DBSIZE') != 0):
                    raise ValueError('fresh private Valkey required for sizing stage')
            finally:
                client.close()
        if not (root / 'dau-prepared-snapshot-restore.json').exists():
            restore.bind(root, lease, guest, original, cert, approval)
        refreshing = ledger and name == 'restore' and not (root / 'dau-delivery-refresh.json').exists()
        session = modern.Session(root)
        disk = live.engine_disk(session)
        attempts = [*previous.get('attempts', []), {k: v for k, v in previous.items() if k != 'attempts'}] if previous else []
        value = dict(status='RUNNING', started_utc=at().isoformat(), source=approval['hybrid_k20_source_commit'],
            batch_candidates=batch_candidates, attempts=attempts)
        save(marker, value)
        try:
            result = asyncio.run(live.run(root,
                sample_debt=lambda current, phase, pending: live.resource_debt(current, phase, pending, disk),
                verify_storage=lambda path, output: live.storage_probe(path, output, disk),
                verify_delivery_stability=live.append_only_audit, pretraffic=callback, skip_restore_spots=name != 'restore',
                refresh_delivery=refreshing))
        except Exception as error:
            output = root / 'cells/dau-sustain/live'
            result = read(output / 'calibration.json') if (output / 'calibration.json').exists() else None
            value.update(status='CALIBRATION_STOP' if result and not result['drained'] else 'REFUSED',
                failure_class=type(error).__name__, finished_utc=at().isoformat())
            save(marker, value)
            raise
        else:
            value.update(status='COMPLETED', result=result['status'], finished_utc=at().isoformat())
            save(marker, value)
        finally:
            cells.stop(root)
