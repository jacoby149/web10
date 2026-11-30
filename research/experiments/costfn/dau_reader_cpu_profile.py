"""Measure isolated DAU reader CPU before admitting calibration."""
import asyncio
import os
from statistics import mean
import time

from arm_f_native import save
from dau_calibration_diagnostics import process_ticks
from dau_serving_bundle import read_port
from dau_sustain_dispatch import Dispatch
from dau_sustain_live import classify
from dau_sustain_timed import assign_readers


def marks(workers):
    return {port: process_ticks(pid) for port, pid in workers.items() if port != 80}


def cpu_seconds(before, after, hz):
    if before.keys() != after.keys() or not before or hz <= 0:
        raise ValueError('CPU sample changed worker population or tick rate')
    total = 0
    for port, start in before.items():
        finish = after[port]
        if start['start_ticks'] != finish['start_ticks'] or any(finish[k] < start[k] for k in ('user', 'system')):
            raise ValueError('reader process or counter changed during CPU profiling')
        total += sum(finish[k] - start[k] for k in ('user', 'system'))
    return total / hz


def prediction(demand):
    if not 0 < demand < float('inf'):
        raise ValueError('positive finite measured CPU demand required')
    return dict(reader_processes=8, api_core_seconds_per_read=demand, ceiling_reads_per_second=8 / demand,
        average=dict(offered=2.9, required_cpu_cores=2.9 * demand, cpu_budget_fits=2.9 * demand <= 8),
        peak=dict(offered=15, required_cpu_cores=15 * demand, cpu_budget_fits=15 * demand <= 8),
        scope='CPU-only ceiling; not an achieved throughput or queue/drain prediction')


async def isolated(output, driver, readers, workers, *, label='isolated'):
    hz = os.sysconf('SC_CLK_TCK')
    http = driver.http
    serial = []
    for actor in readers[:12]:
        port = driver.read_ports[actor['index'] % len(driver.read_ports)]
        token = read_port.set(port)
        post = http.post
        start = marks(workers)
        main_finish = None

        async def observe(*args, **kwargs):
            nonlocal main_finish
            first = main_finish is None
            result = await post(*args, **kwargs)
            if first:
                main_finish = marks(workers)
            return result

        try:
            http.post = observe
            page = await http.sequence(driver.reader_tokens[actor['reader']], actor['groups'], phase='cpu-isolated')
            end = marks(workers)
        finally:
            http.post = post
            read_port.reset(token)
        if main_finish is None or page['path_mode'] != 'F_DOCUMENT_STREAM_V1':
            raise ValueError('isolated probe did not serve a complete indexed feed')
        by_id = {row['request_id']: row for row in http.records}
        serial.append(dict(reader_index=actor['index'], main_cpu_s=cpu_seconds(start, main_finish, hz),
            followups_cpu_s=cpu_seconds(main_finish, end, hz), elapsed_ms=page['elapsed_ms'],
            requests=[dict(request_id=rid, path=by_id[rid]['path'], http_ms=by_id[rid]['elapsed_ms'],
                **{key: http.observation(rid).get(key) for key in ('phases_ms', 'unattributed_handler_ms', 'dau_derived_cache')})
                for rid in page['request_ids']]))
        save(output / ('cpu-profile-' + label + '-progress.json'), serial)
    return serial


async def profile(root, output, driver, readers, workers, *, filename='dau-8x16-prediction.json'):
    serial = await isolated(output, driver, readers, workers)
    hz = os.sysconf('SC_CLK_TCK')
    # Light diagnostic only, not the 2.9/s calibration. Count CPU through the
    # final completion so work in flight never inflates CPU per completion.
    stop = asyncio.Event()
    records = []
    dispatch = Dispatch(limit=2048, record=records.append, abort=stop)
    phase = dict(name='CAL', duration_s=60, rate=1.0)
    before = marks(workers)
    started = time.monotonic()
    origin = asyncio.get_running_loop().time()
    try:
        await dispatch.offer(list(assign_readers([phase], readers)), origin=origin, end=origin + phase['duration_s'],
            operation=lambda entry: driver.read(entry, readers[entry['reader_index']]), classify=classify)
    finally:
        await dispatch.drain(None)
    elapsed = time.monotonic() - started
    after = marks(workers)
    cpu = cpu_seconds(before, after, hz)
    counts = dict(dispatch.counts)
    save(output / 'cpu-profile-light.json', dict(counts=counts, elapsed_s=elapsed, cpu_s=cpu, records=records))
    if stop.is_set() or counts.get('completed') != 60 or counts.get('failed', 0):
        raise ValueError('light CPU experiment did not complete all 60 offered feeds')
    result = dict(status='PROFILED_BEFORE_CALIBRATION', isolated=serial,
        isolated_mean_main_cpu_s=mean(row['main_cpu_s'] for row in serial),
        isolated_mean_followups_cpu_s=mean(row['followups_cpu_s'] for row in serial),
        light=dict(counts=counts, duration_s=elapsed, reader_cpu_s=cpu, per_complete_cpu_s=cpu / 60),
        prediction=prediction(cpu / 60))
    save(root / filename, result)
    return result
