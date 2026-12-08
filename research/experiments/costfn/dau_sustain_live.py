"""Host-side dispatcher and private native evidence collection for the DAU cell."""

import asyncio
from contextlib import ExitStack
from datetime import UTC, datetime
import json
import os
from pathlib import Path
import shutil
import statistics

from arm_f_http import HTTP
from arm_f_native import save
from arm_satellite_sql import literal as q
from costfn_task import ParityDivergence, digest, read
from dau_sustain_dispatch import Dispatch
import dau_calibration_diagnostics as diagnostics
import dau_sustain_memory as memory
import dau_sustain_native_audit as native
import dau_sustain_parity as parity
import dau_sustain_scope_transport as transport
import dau_sustain_timed as timed
import dau_sustain_workload as wl
import dau_windowed_verify as windowed
import dau_serving_bundle as serving
import engagement_cells as cells
import engagement_modern as modern
import restore_realism as restore


CALIBRATION = (dict(name='CAL', duration_s=120, rate=2.9), dict(name='CAL-BURST', duration_s=60, rate=15.0))
MEASUREMENT = tuple(phase for phase in wl.PHASES if phase['rate'])


def oracle_directory(approval):
    return 'dau-diverse-900-oracles' if approval.get('dau_diverse_readers') else 'dau-reader-oracles'


def private_packets(root, population=None):
    approval = read(root / 'admission.json')
    population = population or approval.get('dau_diverse_readers') or wl.READERS
    directory = root / oracle_directory(approval)
    index = read(directory / 'oracle-index.json')
    packets = {}
    for row in index['readers']:
        path = directory / f"reader-{row['index']:03d}" / 'oracle.json'
        if digest(path) != row['sha256']:
            raise ValueError('reader oracle changed after preparation')
        value = read(path)
        if row['reader'] != value['profile']['reader'] or row['index'] in packets:
            raise ValueError('reader oracle index has different or duplicate identities')
        packets[row['index']] = value
    if set(packets) != set(range(population)):
        raise ValueError('indexed oracle population is incomplete')
    return packets


def record_to(path):
    def record(row):
        with path.open('a') as stream:
            stream.write(json.dumps(row, sort_keys=True) + '\n')
    return record


def classify(error):
    if isinstance(error, ParityDivergence):
        return 'parity', True
    if 'Memory limit' in str(error) or 'code 241' in str(error):
        return 'engine_memory_refusal', True
    if 'No space left on device' in str(error):
        return 'disk_exhaustion', True
    code = getattr(getattr(error, 'response', None), 'status_code', None)
    if code is not None:
        return f'http_{code}', code >= 500
    if 'Timeout' in type(error).__name__:
        return 'timeout', True
    return 'runtime_error', True


def service_pid(session, service):
    name = restore.command(session.compose, session.env, 'ps', '-q', service).decode().split()
    if len(name) != 1:
        raise ValueError(f'exactly one owned {service} container required')
    return int(restore.command(['docker', 'inspect', '--format', '{{.State.Pid}}', name[0]], session.env))


def engine_disk(session):
    container = restore.command(session.compose, session.env, 'ps', '-q', 'clickhouse').decode().strip()
    if not container or '\n' in container:
        raise ValueError('exact owned ClickHouse container required for disk attribution')
    info = json.loads(restore.command(['docker', 'inspect', container], session.env))[0]
    matches = [Path(item['Source']) for item in info['Mounts'] if item['Destination'] == '/var/lib/clickhouse']
    if len(matches) != 1:
        raise ValueError('cannot identify the actual ClickHouse data device')
    return matches[0]


def io_sample(path):
    dev = path.stat().st_dev
    # Match the full block-device backing the mounted database, not the first
    # NVMe-labelled device or a container-only path.
    import os
    for line in Path('/proc/diskstats').read_text().splitlines():
        fields = line.split()
        if len(fields) >= 14 and (int(fields[0]), int(fields[1])) == (os.major(dev), os.minor(dev)):
            return dict(device=fields[2], read_bytes=int(fields[5]) * 512, write_bytes=int(fields[9]) * 512,
                busy_ms=int(fields[12]), weighted_busy_ms=int(fields[13]), in_progress=int(fields[11]),
                writes=int(fields[7]), write_ms=int(fields[10]),
                flushes=int(fields[18]) if len(fields) >= 20 else None,
                flush_ms=int(fields[19]) if len(fields) >= 20 else None)
    raise ValueError('ClickHouse device lacks attributable guest I/O counters')


def storage_probe(root, output, disk, *, demand=1_850_000_000):
    """Bounded direct-read class calibration on verified existing Parquet bytes."""
    probe = (root / 'input/content_events.parquet').resolve()
    if not probe.is_file() or probe.stat().st_dev != disk.stat().st_dev or probe.stat().st_size < 1024**3:
        raise ValueError('verified same-device probe input is unavailable; no disk binding inferred')
    before = io_sample(disk)
    raw = restore.command(['fio', '--readonly', '--name=dau-class-storage', '--rw=read', '--direct=1',
        '--ioengine=libaio', '--iodepth=32', '--bs=1M', '--time_based=1', '--runtime=30',
        '--size=' + str(probe.stat().st_size // 1024**2 * 1024**2), '--filename=' + str(probe),
        '--output-format=json'], None, timeout=90)
    data = json.loads(raw)
    save(output / 'storage-probe.json', data)
    if len(data['jobs']) != 1 or data['jobs'][0]['error'] or data['jobs'][0]['write']['io_bytes']:
        raise ValueError('bounded read-only class calibration did not complete')
    read_result = data['jobs'][0]['read']
    after = io_sample(disk)
    actual = int(read_result['bw_bytes'])
    return dict(outcome='NON_BINDING' if actual > demand else 'INSUFFICIENT_STORAGE_HEADROOM',
        binding_resource=None if actual > demand else 'storage', demand_bytes_per_second=demand,
        observed_bytes_per_second=actual, before=before, after=after,
        method='direct sequential class headroom probe plus separate actual calibration resource trace; not production supply')


def append_only_audit(session, output, started, ended):
    def ts(value):
        return 'parseDateTime64BestEffort(' + q(value.isoformat()) + ",6,'UTC')"
    session.query('dau_flush_audit', 'SYSTEM FLUSH LOGS')
    rows, identity = session.rows('dau_delivery_audit_mutations', 'SELECT mutation_id,command,create_time '
        "FROM system.mutations WHERE database='web10' AND table='content_events'")
    changes, ddl_id = session.rows('dau_delivery_audit_ddl', 'SELECT query_id,query_kind,toString(type) AS type '
        "FROM system.query_log WHERE has(tables,'web10.content_events') "
        "AND query_kind IN ('Delete','Alter','Truncate','Drop','Rename','Exchange') AND query_start_time_microseconds<="
        + ts(ended) + ' AND event_time_microseconds>=' + ts(started))
    save(output / 'raw-delivery-mutation-audit.json', dict(mutations=rows, statements=changes,
        receipts=[native.native_finish(session, identity), native.native_finish(session, ddl_id)]))
    return not (rows or changes)


def verify_no_reader_delivery_writes(session, output, label, start):
    """Verify the seeded 24h delivery dedupe held; never bypass its live read."""
    session.query('dau_flush_writer_only_' + label, 'SYSTEM FLUSH LOGS')
    rows, identity = session.rows('dau_writer_only_' + label, 'SELECT count() AS inserts,sum(written_rows) AS rows '
        "FROM system.query_log WHERE type='QueryFinish' AND query_kind='Insert' AND written_rows>0 "
        "AND has(tables,'web10.content_events') AND event_time_microseconds>=parseDateTime64BestEffort("
        + q(start.isoformat()) + ",6,'UTC')")
    save(output / ('writer-only-' + label + '.json'), dict(counts=rows, proof=native.native_finish(session, identity)))
    if len(rows) != 1 or int(rows[0]['inserts']) or int(rows[0]['rows']):
        raise ValueError('new reader-delivery writes violated the writer-only traffic fence')


def resource_debt(session, phase, in_flight, disk):
    parts, _ = session.rows('dau_timed_parts', "SELECT table,count() AS n FROM system.parts WHERE database='web10' AND active "
        "AND table IN ('documents','engagement_documents','content_events','doc_groups') GROUP BY table")
    by_table = {row['table']: int(row['n']) for row in parts}
    values = {'parts:' + table: by_table.get(table, 0) for table in ('documents', 'engagement_documents', 'content_events', 'doc_groups')}
    rows, _ = session.rows('dau_timed_debt', "SELECT (SELECT coalesce(sum(total_size_bytes_compressed*(1-least(1.,greatest(0.,progress)))),0) "
        "FROM system.merges WHERE database='web10') "
        "AS merge_bytes,(SELECT count() FROM system.mutations WHERE database='web10' AND is_done=0) AS pending,"
        "(SELECT value FROM system.metrics WHERE metric='MemoryTracking') AS tracked")
    rss = restore.command(['ps', '-eo', 'rss='], None, timeout=10).decode()
    values.update({'merge_queue:bytes': int(rows[0]['merge_bytes']), 'mutations:pending': int(rows[0]['pending']),
        'engine_memory:bytes': int(rows[0]['tracked']), 'disk_free:bytes': shutil.disk_usage(disk).free,
        'host_rss:kb': sum(map(int, rss.split())), 'in_flight:reads': in_flight})
    return dict(values=values, io=io_sample(disk))


async def credentials(http, readers, writers):
    tokens = {}
    for actor in [*readers, *writers]:
        user = actor['reader']
        if user in tokens:
            raise ValueError('duplicate or overlapping reader/writer identity')
        tokens[user] = await http.login(user)
    return tokens


async def calibration(driver, readers, record, observe, abort, bound, *, clocks=None, phases=CALIBRATION):
    dispatcher = Dispatch(limit=2048, record=record, abort=abort)
    origin = asyncio.get_running_loop().time()
    try:
        for phase in phases:
            if abort.is_set():
                break
            finished = asyncio.Event()
            observer = asyncio.create_task(observe(phase['name'], dispatcher, origin, finished))
            try:
                await dispatcher.offer(list(timed.assign_readers([phase], readers)), origin=origin,
                    end=origin + phase['duration_s'], operation=lambda entry: driver.read(entry, readers[entry['reader_index']]),
                    classify=classify)
            finally:
                if clocks is not None:
                    from time import time_ns, monotonic_ns

                    clocks[phase['name']] = dict(start=round(origin * 1e9), end=min(monotonic_ns(), round((origin + phase['duration_s']) * 1e9)),
                        epoch_offset_ns=time_ns() - monotonic_ns())
                finished.set()
                await observer
            origin += phase['duration_s']
    except Exception:
        abort.set()
        await dispatcher.drain(None)
        raise
    return dispatcher, await dispatcher.drain(bound)


def timed_responses(output, phases, finished):
    paths = [path for path in (output / 'responses').glob('*.json')
        if any(path.name.rsplit('-', 1)[0] == phase for phase in phases)]
    responses = [read(path) for path in paths]
    ids = [key for row in responses for key in row['request_ids']]
    if len(responses) != finished or len(ids) != 4 * finished or len(set(ids)) != len(ids):
        raise ValueError('async read receipts require four distinct response IDs per completed feed')
    return responses, ids


def collect_async_reads(cell, output, phases, finished, *, reader_workers=8):
    from dau_read_spool import collect

    responses, ids = timed_responses(output, phases, finished)
    workers = collect(cell, ids, workers=reader_workers)
    return responses, dict(responses=len(responses), exact_ids=len(ids), workers=workers)


def phase_reconciliation(records, phases):
    result = {}
    for phase in phases:
        name = phase['name']
        window = [record for record in records if record['phase'] == name]
        succeeded = [record for record in window if record['error_class'] is None]
        in_window = [record for record in succeeded if record['finished_s'] <= phase['duration_s']]
        result[name] = dict(scheduled=len(wl.read_schedule([phase])), offered=sum(r['offered_s'] is not None for r in window),
            started=sum(r['started_s'] is not None for r in window), completed=len(succeeded),
            completed_in_window=len(in_window), achieved_rps=len(in_window) / phase['duration_s'],
            successful_latency=wl.percentiles([(row['finished_s'] - row['started_s']) * 1000 for row in succeeded]),
            errors=sum(r['error_class'] is not None for r in window))
    return result


def debt_summary(records):
    phases = {}
    for name in ('CAL', 'CAL-BURST', 'W', 'A', 'B', 'D'):
        rows = [row for row in records if row['phase'] == name]
        if not rows:
            continue
        samples = [dict(i=row['elapsed_s'], values=row['debt']['values']) for row in rows]
        values = samples[0]['values']
        if any(set(row['values']) != set(values) for row in samples):
            raise ValueError('resource samples omitted a debt quantity')
        slopes = wl.slope(samples) if len(samples) >= 2 else {}
        sustained = wl.sustained_positive(samples) if len(samples) >= 4 else {}
        # Declining free disk is increasing debt, not shrinking debt.
        if len(samples) >= 4 and 'disk_free:bytes' in values:
            half = len(samples) // 2
            sustained['disk_free:bytes'] = (wl.slope(samples[:half])['disk_free:bytes'] < 0
                and wl.slope(samples[half:])['disk_free:bytes'] < 0)
        first_io, last_io = rows[0]['debt']['io'], rows[-1]['debt']['io']
        if first_io['device'] != last_io['device']:
            raise ValueError('data device changed during resource window')
        phases[name] = dict(samples=len(rows), start=values, end=samples[-1]['values'],
            slope_per_second=slopes, sustained_debt=sustained,
            virtual_device=first_io['device'], elapsed_s=samples[-1]['i'] - samples[0]['i'],
            read_bytes=last_io['read_bytes'] - first_io['read_bytes'],
            written_bytes=last_io['write_bytes'] - first_io['write_bytes'])
    return phases


def evidence_verdict(phases, resources, dispatch):
    required = {'CAL', 'CAL-BURST', 'A', 'B'}
    complete = required <= set(resources) and all(resources[name]['samples'] >= 4 for name in required)
    rate = all(phases[name]['scheduled'] == phases[name]['offered'] == phases[name]['started']
        and phases[name]['achieved_rps'] >= offered * 0.95 for name, offered in (('A', 15), ('B', 2.9)))
    return dict(resource_traces_complete=complete, achieved_rate_gate=rate, drain_gate=dispatch['drain_ok'],
        named_debt=[name for name, flag in resources.get('A', {}).get('sustained_debt', {}).items() if flag],
        errors=sum(phases[name]['errors'] for name in ('A', 'B')),
        custody='NOT_YET_VERIFIED', experiment_capacity='NOT_CLAIMED_BY_ON_HOST_CONTROLLER')


def saturation_observation(phase, elapsed, records):
    """Observe the predeclared <50% completion gate over an actual 60s window."""
    if phase not in ('A', 'B') or not wl.SATURATION_SECONDS <= elapsed <= wl.phase(phase)['duration_s']:
        return None
    expected = wl.phase(phase)['rate'] * wl.SATURATION_SECONDS
    completed = sum(row['phase'] == phase and row['error_class'] is None
        and elapsed - wl.SATURATION_SECONDS < row['finished_s'] <= elapsed for row in records)
    if completed < expected * wl.SATURATION_FRACTION:
        return dict(phase=phase, reason='SUSTAINED_ACHIEVED_RATE_COLLAPSE',
            window_seconds=wl.SATURATION_SECONDS, expected=expected, completed=completed, elapsed_s=elapsed)
    return None


def preserve_precalibration_cell(root, session):
    """Keep a refused calibration before booting a new cell on the same store."""
    cell = root / 'cells/dau-sustain'
    if not cell.exists():
        return None
    output = cell / 'live'
    records = output / 'reads.jsonl'
    prior_calibration = output / 'calibration.json'
    if prior_calibration.exists():
        trial = read(prior_calibration)
        if trial.get('drained') is True and not trial.get('counts', {}).get('failed'):
            raise ValueError('successful calibration already exists; do not repeat it')
    if (any((output / name).exists() for name in ('storage.json', 'raw-views-before.json',
            'live-receipt.json', 'saturation-stop.json')) or any((output / 'publication-acks').glob('*.json'))):
        raise ValueError('calibration completed or live work began; a calibration-only retry is not safe')
    if records.exists() and any(json.loads(line)['phase'] not in ('CAL', 'CAL-BURST')
            for line in records.read_text().splitlines()):
        raise ValueError('do not restart a cell that offered measured or warm-up traffic')
    # The CLI poller itself concurrently issues SYSTEM FLUSH LOGS and looks
    # like live work in system.processes. Use the verified synchronous
    # private connection, not a filter that might hide old calibration work.
    with transport.connect(session) as direct:
        running, identity = direct.rows('dau_calibration_retry_no_active_native',
            'SELECT count() AS n FROM system.processes WHERE query_id!=currentQueryID()')
        native.native_finish(direct, identity)
    if int(running[0]['n']):
        raise ValueError('original native work remains active; do not replace calibration cell')
    stamp = datetime.now(UTC).strftime('%Y%m%dT%H%M%S%fZ')
    saved = cell.with_name('dau-sustain-refused-calibration-' + stamp)
    cell.rename(saved)
    save(root / ('dau-preserved-calibration-' + stamp + '.json'), dict(cell=saved.name,
        committed_publications=0, measured_or_warmup_offers=0, native_work_active=0,
        preparation_reused=True, restored_deliveries_untouched=True))
    return saved


async def run(root, *, sample_debt, verify_storage, verify_delivery_stability, snapshot_only=False, profile_reads=None,
              pretraffic=None, skip_restore_spots=False, refresh_delivery=False):
    """Run the measured HTTP contract; keep all results private until proof holds.

    Caller supplies the admitted storage calibration and independent
    append-only delivery proof. A missing or failed gate cannot degrade to an
    approximate oracle or to an unsupported resource attribution.
    """
    approval = read(root / 'admission.json')
    if refresh_delivery and (not approval.get('dau_slot_ledger') or pretraffic is None or skip_restore_spots):
        raise ValueError('delivery refresh limited to preparation on the admitted ledger copy')
    restored = approval.get('dau_prepared_snapshot_id') is not None
    diverse = approval.get('dau_diverse_readers')
    bundle_name = 'dau-diverse-900-cell-bundle.json' if diverse else ('dau-replay-cell-bundle.json' if restored else 'dau-cell-bundle.json')
    bundle = read(root / bundle_name)
    population = diverse or wl.READERS
    packets = private_packets(root, population)
    selected = [packets[index]['profile'] for index in range(population)]
    writers = bundle['writers']['actors']
    session = modern.Session(root)
    preserved = preserve_precalibration_cell(root, session)
    bundle_active = serving.enabled(approval)
    headroom = serving.headroom_enabled(approval)
    ports = serving.ports(headroom) if bundle_active else ()
    restore_proof = None
    if headroom and not snapshot_only:
        restore_proof = windowed.snapshot_restore_proof(root, approval)
    if bundle_active:
        driver_fds = serving.driver_limit()
        serving.configure_engine(root, session, headroom=headroom)
    experiment = windowed.enabled(approval)
    comparison = None
    if experiment and (root / 'dau-oracle-clock-repair.json').is_file():
        paths = sorted(root.glob('cells/dau-sustain-refused-calibration-*/live/preparation-comparison.json'))
        source = paths[0] if paths else preserved / 'live/preparation-comparison.json'
        windowed.repair_report(root, root / 'costfn-task-diverse.json', source)
        comparison = read(source)
    old = await windowed.baseline(root, session, packets[0]) if experiment and not headroom else None
    cell = cells.boot(root, 'dau-sustain', 'ordinary', 'uniform', aggregate=True, dau=True,
        dau_preparation_path='windowed' if experiment else None)
    output = cell / 'live'
    output.mkdir(mode=0o700)
    if bundle_active:
        save(output / 'serving-bundle.json', dict(profile=headroom or None,
            read_processes=len(ports), publication_processes=1, read_thread_tokens=serving.worker_layout(headroom)[1][2],
            publication_thread_tokens=serving.WRITE_TOKENS, query_threads=serving.ENGINE_THREADS,
            server_concurrent_queries=serving.engine_concurrency(headroom), merge_pool=serving.MERGE_POOL,
            retained_connections_per_process=serving.pool_size(headroom, 'read'),
            retained_publication_connections=serving.pool_size(headroom, 'write'),
            api_nofile=memory.DAU_API_NOFILE, engine_nofile=serving.ENGINE_NOFILE, driver_nofile=driver_fds))
    http = HTTP(cell, session, cell / 'http')
    envelope = approval['dau_envelope']
    pids = service_pid(session, 'clickhouse'), service_pid(session, 'api')
    io_disk = None
    if approval.get('dau_slot_arm') or approval.get('dau_slot_ledger'):
        group = memory.cgroup(pids[1], Path('/proc'), Path('/sys/fs/cgroup'))
        if int((group / 'memory.max').read_text()) != envelope['api_bytes']:
            raise ValueError('live API memory cap differs from the matched slot comparison')
        io_disk = engine_disk(session)
    limits = memory.api_descriptors(pids[1])
    if any((row['soft'], row['hard']) != (memory.DAU_API_NOFILE, memory.DAU_API_NOFILE) for row in limits):
        raise ValueError('live API descriptor limits differ from the DAU calibration setup')
    save(output / 'api-descriptor-preflight.json', limits)
    worker_processes = {}
    if bundle_active:
        worker_processes = serving.worker_pids(limits, headroom=headroom)
        save(output / 'api-worker-pids.json', worker_processes)
        native_limits = memory.api_descriptors(pids[0])
        if any((row['soft'], row['hard']) != (serving.ENGINE_NOFILE, serving.ENGINE_NOFILE) for row in native_limits):
            raise ValueError('live ClickHouse descriptor limits differ from the DAU bundle')
        save(output / 'engine-descriptor-preflight.json', native_limits)
    direct_ingress = approval.get('dau_direct_ingress') is True
    if direct_ingress:
        from dau_ingress import direct_routes, socket_snapshot

        container, = restore.command(session.compose, session.env, 'ps', '-q', 'api').decode().split()
        info, = json.loads(restore.command(['docker', 'inspect', container], session.env))
        if info['State']['Pid'] != pids[1]:
            raise ValueError('direct DAU route does not match the owned API process')
        http.direct_readers = direct_routes(info, ports)
        ingress_ports = tuple(internal for _, internal in http.direct_readers.values())
        save(output / 'ingress-route.json', dict(mode='direct-container', ports={port: internal
            for port, (_, internal) in http.direct_readers.items()}))
    abort = asyncio.Event()
    read_sink = record_to(output / 'reads.jsonl')
    observed_reads = []

    def record_read(row):
        read_sink(row)
        observed_reads.append(row)

    record_write = record_to(output / 'writes.jsonl')
    resources = record_to(output / 'resources.jsonl')
    started_utc = datetime.now(UTC)
    utilization = approval.get('dau_calibration_utilization') is True
    ledger = approval.get('dau_slot_ledger') is True
    async_receipts = approval.get('dau_slot_async_read_receipts') is True
    protect_offer_loop = approval.get('dau_forms_only') is True
    stack_tasks = []
    probe_stack = ExitStack()
    direct = None

    async def sample_window(phase, dispatch, origin, stop):
        loop = asyncio.get_running_loop()
        while not stop.is_set():
            if direct_ingress and phase == 'CAL-BURST':
                snapshot = await asyncio.to_thread(socket_snapshot, pids[1], ingress_ports)
                diagnostics.append(output / 'ingress-socket-queues.jsonl', snapshot)
            values = await asyncio.to_thread(sample_debt, session, phase, len(dispatch.pending))
            host = await asyncio.to_thread(memory.sample, *pids, engine_cap=envelope['container_bytes'],
                server_cap=envelope['server_bytes'])
            descriptors = await asyncio.to_thread(memory.api_descriptors, pids[1])
            elapsed = loop.time() - origin
            resources(dict(phase=phase, elapsed_s=elapsed, debt=values, memory=host, api_descriptors=descriptors,
                guest_cpu=Path('/proc/stat').read_text().splitlines()[0]))
            if utilization and (bundle_active or phase in ('CAL', 'CAL-BURST')):
                if protect_offer_loop and phase == 'CAL-BURST':
                    point = await asyncio.to_thread(diagnostics.host_probe, *pids, workers=worker_processes)
                else:
                    point = diagnostics.host_probe(*pids, workers=worker_processes)
                point['engine_queue'] = await asyncio.to_thread(diagnostics.engine_queue, direct)
                if io_disk is not None:
                    point['container_device_io'] = await asyncio.to_thread(diagnostics.container_io, *pids, io_disk)
                    point['memory_boundary'] = await asyncio.to_thread(memory.boundary, *pids)
                diagnostics.append(output / 'utilization-samples.jsonl', dict(phase=phase, elapsed_s=elapsed,
                    **point, host_memory=host, io=values['io'], debt=values['values'], api_descriptors=descriptors))
            collapse = saturation_observation(phase, elapsed, observed_reads)
            if collapse is not None:
                save(output / 'saturation-stop.json', dict(**collapse, debt=values))
                abort.set()
                return
            try:
                await asyncio.wait_for(stop.wait(), 10)
            except TimeoutError:
                pass

    async def observe(phase, dispatch, origin, stop):
        try:
            if ledger and phase == 'CAL-BURST':
                sampler = os.environ.get('DAU_SLOT_STACK_BINARY', '/opt/dau-venv/bin/py-spy')
                for port, pid in worker_processes.items():
                    if port == 80:
                        continue
                    outfile = output / f'burst-stack-{port}.txt'
                    process = await asyncio.create_subprocess_exec(sampler, 'record',
                        '--format', 'raw', '--rate', '9', '--duration', '60', '--idle', '--nonblocking',
                        '--pid', str(pid), '--output', str(outfile), stdout=asyncio.subprocess.DEVNULL,
                        stderr=asyncio.subprocess.PIPE)
                    stack_tasks.append((port, process))
            await sample_window(phase, dispatch, origin, stop)
        except Exception:
            abort.set()
            raise

    async def bank_stack_status():
        while stack_tasks:
            port, process = stack_tasks.pop(0)
            _, error = await process.communicate()
            save(output / f'burst-stack-{port}-status.json', dict(exit=process.returncode, diagnostic=error.decode(errors='replace')))

    try:
        if utilization:
            direct = probe_stack.enter_context(transport.connect(session))
            diagnostics.inventory(direct, output, serving_bundle=bundle_active)
        journal_path = cell / 'fanout-state/journal/intents.sqlite'
        first_write_sequence = native.bootstrap_sequence(journal_path)
        save(output / 'publication-boundary.json', dict(first_excluded_sequence=first_write_sequence,
            reason='verified derived-cache bootstrap, not scheduled publication'))
        tokens = await credentials(http, selected, writers)
        if restored:
            for port in ports:
                (await http.client.get(f'http://127.0.0.1:{port}/docs')).raise_for_status()
            rows = [json.loads(line) for line in (cell / 'fanout-state/utilization-queues.jsonl').read_text().splitlines()]
            inventory = {row['worker_port']: row for row in rows if 'client_pool' in row}
            if set(inventory) != set(worker_processes):
                raise ValueError('not all reader/publisher process settings were observed')
            save(output / 'guest-worker-settings.json', inventory)
        driver = timed.HTTPWorkload(http, output, run_id=bundle['run_id'], reader_tokens=tokens,
            writers=writers, writer_tokens=tokens, read_ports=ports)
        read_only_start = datetime.now(UTC)
        if refresh_delivery:
            import dau_slot_refresh

            refresh_start = dau_slot_refresh.start(root, session, read_only_start)
        if skip_restore_spots:
            if restore_proof is None or pretraffic is None or not (approval.get('dau_query_cache') or approval.get('dau_no_app_cache')):
                raise ValueError('skipping duplicate restore spots requires the proved cache runner')
        elif restore_proof is not None:
            spot = {index: packets[index] for index in ((0, 449, 899) if diverse else (0, 74, 149))}
            await windowed.verify(root, session, http, spot, tokens, None, output)
            save(root / 'dau-prepared-snapshot-verified.json', dict(**restore_proof, spot_checked=list(spot),
                parity_sha256=digest(output / 'preparation-oracle-parity.json')))
        elif experiment:
            await windowed.verify(root, session, http, packets, tokens, old, output, comparison=comparison)
        if snapshot_only:
            result = dict(status='PREPARED_BEFORE_CALIBRATION', readers=len(packets),
                oracle_index_sha256=digest(root / 'dau-reader-oracles/oracle-index.json'),
                oracle_receipt_sha256=digest(output / 'preparation-oracle-parity.json'),
                selection_sha256=digest(root / 'dau-diverse-reader-selection.json'),
                cell_bundle_sha256=digest(root / 'dau-cell-bundle.json'), effective_profile=headroom)
            save(root / 'dau-prepared-snapshot-seal.json', result)
            return result
        if profile_reads is not None:
            result = await profile_reads(root, output, driver, selected, worker_processes)
            await asyncio.to_thread(verify_no_reader_delivery_writes, session, output, 'profiling', read_only_start)
            return result
        if pretraffic is not None:
            if approval.get('dau_memory_rebalance') is True:
                before_memory = await asyncio.to_thread(memory.boundary, *pids)
                save(output / 'memory-before-pretraffic.json', before_memory)
            proceed = await pretraffic(root, output, driver, selected, worker_processes, session, packets)
            if approval.get('dau_memory_rebalance') is True:
                after_memory = await asyncio.to_thread(memory.boundary, *pids)
                save(output / 'memory-after-pretraffic.json', after_memory)
                if any(after_memory[role]['events'][key] != before_memory[role]['events'][key]
                        for role in ('api', 'engine') for key in ('oom', 'oom_kill')):
                    raise ValueError('rebalanced preflight refused after service memory exhaustion')
            if refresh_delivery:
                if proceed:
                    raise ValueError('delivery refresh cannot enter timed traffic')
                await asyncio.to_thread(dau_slot_refresh.verify, root, session, packets,
                    http.capture['requests'][0]['payload'], refresh_start, output)
            else:
                await asyncio.to_thread(verify_no_reader_delivery_writes, session, output, 'pretraffic', read_only_start)
            if not proceed:
                return dict(status='PREFLIGHT_ONLY')
        peak_only = approval.get('dau_peak_only') is True
        if peak_only and (population != wl.DIVERSE_READERS or not ledger or not async_receipts):
            raise ValueError('peak-only requires the 900-reader ledger admission')
        idle = []
        for actor in ([] if peak_only else selected[:3]):
            routed = serving.read_port.set(ports[actor['index'] % len(ports)] if ports else None)
            try:
                value = await http.sequence(tokens[actor['reader']], actor['groups'], phase='idle')
            finally:
                serving.read_port.reset(routed)
            if value['path_mode'] != 'F_DOCUMENT_STREAM_V1':
                raise ValueError('idle baseline did not use certified indexed path')
            idle.append(value['elapsed_ms'])
            if utilization and len(idle) == 1:
                save(output / 'utilization-one-read.json', dict(reader_index=actor['index'],
                    request_ids=value['request_ids'], elapsed_ms=value['elapsed_ms'], path_mode=value['path_mode']))
        bound = 3.0 if peak_only else wl.DRAIN_MULTIPLIER * statistics.median(idle) / 1000
        if io_disk is not None:
            save(output / 'memory-before-calibration.json', memory.boundary(*pids))
        shape = __import__('dau_sizing').for_record(approval)
        if shape is not None and (not peak_only or not protect_offer_loop or approval.get('dau_direct_tallies') is not True):
            raise ValueError('sizing needs the exact fresh direct-tally peak-only cell')
        burst_readers = selected[:shape.feeds] if shape else selected
        burst_phases = (shape.burst(CALIBRATION[-1]),) if shape else CALIBRATION[-1:]
        burst_expected = len(burst_readers)
        clocks = {} if ledger else None
        ingress = approval.get('dau_ingress_ledger') is True
        if ledger:
            import dau_slot_ledger

            token = dau_slot_ledger.calibrating.set(True)
            try:
                cal, drained = await calibration(driver, burst_readers, record_read, observe, abort, bound, clocks=clocks,
                    phases=burst_phases if peak_only else CALIBRATION)
            finally:
                dau_slot_ledger.calibrating.reset(token)
        else:
            cal, drained = await calibration(driver, selected, record_read, observe, abort, bound)
        if ingress and 'CAL-BURST' in clocks:
            from time import monotonic_ns

            clocks['CAL-BURST']['decision'] = monotonic_ns()
            burst_finished_at_decision = sum(row['phase'] == 'CAL-BURST' and row['offered_s'] is not None for row in observed_reads)
        if utilization:
            from time import monotonic_ns

            save(output / 'utilization-calibration-boundary.json', dict(counts=dict(cal.counts),
                drained_within_bound=drained, aborted=abort.is_set(), idle_ms=idle, bound_s=bound,
                assessed_before_waiting_for_later_native_completions=True, decision_monotonic_ns=monotonic_ns()))
        if not drained:
            await cal.drain(None)
        if peak_only:
            # Score the common cutoff against actual completion timestamps,
            # not when the controller got back from its final observer sample.
            completed = [row for row in observed_reads if row['error_class'] is None]
            drained = (len(completed) == burst_expected and all(
                row['finished_s'] <= CALIBRATION[-1]['duration_s'] + bound for row in completed))
        if io_disk is not None:
            save(output / 'memory-after-calibration.json', memory.boundary(*pids))
        save(output / 'calibration.json', dict(counts=dict(cal.counts), drained=drained, idle_ms=idle, bound_s=bound))
        complete_peak_offer = not peak_only or (cal.counts['offered'] == burst_expected
            and {row['reader_index'] for row in completed} == set(range(burst_expected)))
        if protect_offer_loop and peak_only:
            lateness = sorted((row['offered_s'] - row['offset_s']) * 1000 for row in observed_reads
                if row['offered_s'] is not None)
            save(output / 'burst-offer-schedule.json', dict(complete=complete_peak_offer,
                scheduled=cal.counts['scheduled'], offered=cal.counts['offered'], nice=os.getpriority(os.PRIO_PROCESS, 0),
                p95_offer_lag_ms=lateness[(95 * len(lateness) + 99) // 100 - 1] if lateness else None,
                max_offer_lag_ms=max(lateness, default=None),
                missed=[{k: row[k] for k in ('slot', 'offset_s', 'finished_s')} for row in observed_reads
                    if row['error_class'] == 'missed_phase_deadline']))
            await bank_stack_status()
        if headroom:
            await asyncio.to_thread(verify_no_reader_delivery_writes, session, output, 'calibration', read_only_start)
        if async_receipts:
            from dau_form_replay import expected_views

            if cal.counts.get('failed') or cal.counts['finished'] != cal.counts['completed']:
                raise ValueError('failed feeds prevent complete async receipt acceptance')
            if not complete_peak_offer and (not protect_offer_loop or not cal.counts['completed']):
                raise ValueError('exactly one successful burst feed per admitted reader is required')
            phases = ('CAL-BURST',) if peak_only else ('CAL', 'CAL-BURST')
            responses, _ = timed_responses(output, phases, cal.counts['completed'])
            tasks = [asyncio.to_thread(collect_async_reads, cell, output, phases,
                cal.counts['completed'], reader_workers=len(ports))]
            if approval.get('dau_api_log_writer') is True:
                from dau_api_log_native import native_logs

                # Wait for exact metadata inserts while the API is still running,
                # even if research trace custody fails independently.
                tasks.append(asyncio.to_thread(native_logs, session, output, responses,
                    expected=4 * cal.counts['completed'] if peak_only else 4992))
            settled = await asyncio.gather(*tasks, return_exceptions=True)
            for item in settled:
                if isinstance(item, BaseException):
                    raise item
            _, custody = settled[0]
            if approval.get('dau_defer_stdout') is True:
                from dau_read_spool import stdout_custody

                custody['deferred_stdout_exact_ids'] = await asyncio.to_thread(stdout_custody, cell / 'fanout-state', responses)
            if not await asyncio.to_thread(verify_delivery_stability, session, output, read_only_start, datetime.now(UTC)):
                raise ValueError('async calibration views changed')
            expected = expected_views(read(root / 'dau-cached-reader-gate.json')['gate'])
            for response in responses:
                index = response['reader_index']
                windowed.exact(response, packets[index], expected[index])
            save(output / 'read-spool-calibration.json', dict(**custody, exact_ordered_parity='PASS',
                **({'coverage': 'PARTIAL_OFFER'} if not complete_peak_offer else {})))
        if ledger:
            if ingress and 'CAL-BURST' in clocks:
                from dau_ingress import bank

                burst_offered = sum(row['phase'] == 'CAL-BURST' and row['offered_s'] is not None for row in observed_reads)
                clocks['CAL-BURST']['burst_outstanding'] = burst_offered - burst_finished_at_decision
                await asyncio.to_thread(bank, output, http.ingress_records,
                    dau_slot_ledger.request_rows(cell / 'fanout-state'), clocks['CAL-BURST'])
            save(output / 'slot-ledger-clocks.json', clocks)
            await bank_stack_status()
            await asyncio.to_thread(dau_slot_ledger.bank, cell, output, session, clocks)
            if async_receipts and any(value['native_missing'] for value in read(output / 'slot-ledger-summary.json').values()):
                raise ValueError('async calibration is missing native terminal receipts')
        if not complete_peak_offer:
            raise ValueError('exactly one successful burst feed per admitted reader is required')
        if abort.is_set() or not drained:
            raise ValueError('calibration gate failed; measured windows were not admitted')
        if approval.get('dau_slot_arm') == 'control' or approval.get('dau_api_log_writer') is True:
            return dict(status='CALIBRATION_ONLY_CONTROL')
        storage = await asyncio.to_thread(verify_storage, root, output)
        save(output / 'storage.json', storage)
        if storage['outcome'] != 'NON_BINDING':
            value = dict(status='CALIBRATION_STORAGE_STOP', storage=storage, windows='NOT_RUN')
            save(output / 'live-receipt.json', value)
            return value
        before = await asyncio.to_thread(native.views_bookend, session, packets, 'before')
        save(output / 'raw-views-before.json', before)
        measured_start = datetime.now(UTC)
        if async_receipts:
            token = dau_slot_ledger.calibrating.set(True)
        try:
            result = await timed.workload(phases=MEASUREMENT, readers=selected, writer_count=len(writers),
                read=driver.read, write=driver.write, observe=observe, record_read=record_read, record_write=record_write,
                classify=classify, drain_bound=bound, max_reads=2048, max_writes=100, abort=abort)
        finally:
            if async_receipts:
                dau_slot_ledger.calibrating.reset(token)
        measured_end = datetime.now(UTC)
        readers_dispatch = result.pop('reader_dispatch')
        writers_dispatch = result.pop('writer_dispatch')
        # Native work that exceeded the drain gate is still retained and awaited.
        await asyncio.gather(readers_dispatch.drain(None), writers_dispatch.drain(None))
        if async_receipts:
            if readers_dispatch.counts.get('failed'):
                raise ValueError('failed feeds prevent complete async mixed-window custody')
            _, custody = await asyncio.to_thread(collect_async_reads, cell, output,
                ('W', 'A', 'B'), readers_dispatch.counts['completed'], reader_workers=len(ports))
            save(output / 'read-spool-mixed.json', custody)
        if headroom:
            await asyncio.to_thread(verify_no_reader_delivery_writes, session, output, 'sustained', measured_start)
        after = await asyncio.to_thread(native.views_bookend, session, packets, 'after')
        save(output / 'raw-views-after.json', after)
        append_only = await asyncio.to_thread(verify_delivery_stability, session, output, measured_start, measured_end)
        views = native.settled_views(before, after, measured_end, append_only_verified=append_only)
        receipts = [json.loads(line) for line in (output / 'reads.jsonl').read_text().splitlines()]
        successful = {(row['phase'], row['slot']): row['reader_index'] for row in receipts
            if row['phase'] in ('A', 'B') and row['error_class'] is None}
        oracles = {index: dict(rows=value['rows'], followups=[*value['followups'], views[index]])
            for index, value in packets.items()}
        issued = [read(path) for path in sorted((output / 'publication-acks').glob('*.json'))]
        ledger = await asyncio.to_thread(native.reconcile_publications, session,
            journal_path, first_write_sequence, issued,
            {row['reader']: row['groups'] for row in writers}, {row['reader']: row['groups'] for row in selected})
        save(output / 'publication-reconciliation.json', ledger)
        responses = [read(path) for path in sorted((output / 'responses').glob('*.json')) if path.name.startswith(('A-', 'B-'))]
        certified = parity.verify(responses, successful, oracles)
        phases = phase_reconciliation(receipts, (*CALIBRATION, *MEASUREMENT))
        debt = debt_summary([json.loads(line) for line in (output / 'resources.jsonl').read_text().splitlines()])
        value = dict(status='PRIVATE_EVIDENCE_COLLECTED', parity=certified, storage=storage,
            phases=phases, debt=debt, gates=evidence_verdict(phases, debt, result),
            dispatch=result, writers=len(issued), started_utc=started_utc.isoformat(),
            measured_start_utc=measured_start.isoformat(), measured_end_utc=measured_end.isoformat())
        save(output / 'live-receipt.json', value)
        return value
    finally:
        probe_stack.close()
        await http.close()
