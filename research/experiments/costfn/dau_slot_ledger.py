"""Private research-only AnyIO slot timing. Queueing is never occupancy."""
from contextlib import contextmanager
from contextvars import ContextVar
import json
import re
from time import monotonic_ns, thread_time_ns


request = ContextVar('dau_ledger_request', default=None)
held = ContextVar('dau_ledger_slot', default=None)
traffic_phase = ContextVar('dau_ledger_traffic', default=None)
calibrating = ContextVar('dau_ledger_calibrating', default=False)
TIMED_PHASES = ('CAL', 'CAL-BURST', 'W', 'A', 'B')
PRIORITY = ('pool_checkout', 'wire_response', 'engine_roundtrip', 'cache_access', 'serialization', 'response_assembly')


class TimedLimiter:
    def __init__(self, target, state):
        self.target, self.state = target, state
        self.token = None
        self.slot = None

    def _begin(self, queued):
        self.queued = queued
        self.slot = dict(queued=self.queued, start=monotonic_ns(), segments=[])
        self.state['slots'].append(self.slot)
        self.token = held.set(self.slot)

    def cleanup(self):
        if self.token is not None:
            try:
                held.reset(self.token)
            except ValueError:
                return
            self.token = None

    async def __aenter__(self):
        queued = monotonic_ns()
        await self.target.__aenter__()
        self._begin(queued)

    async def __aexit__(self, *args):
        self.cleanup()
        try:
            return await self.target.__aexit__(*args)
        finally:
            if self.slot is not None and 'end' not in self.slot:
                self.slot['end'] = monotonic_ns()

    async def acquire_on_behalf_of(self, borrower):
        queued = monotonic_ns()
        await self.target.acquire_on_behalf_of(borrower)
        self._begin(queued)

    def release_on_behalf_of(self, borrower):
        self.cleanup()
        try:
            return self.target.release_on_behalf_of(borrower)
        finally:
            if self.slot is not None and 'end' not in self.slot:
                self.slot['end'] = monotonic_ns()


@contextmanager
def segment(name, *, result_id=None):
    slot = held.get()
    if slot is None:
        yield
        return
    start = monotonic_ns()
    try:
        yield
    finally:
        slot['segments'].append(dict(name=name, start=start, end=monotonic_ns(), query_id=result_id() if result_id else None))


def install():
    from functools import wraps
    import anyio.to_thread as threads
    from urllib3.connectionpool import HTTPConnectionPool
    from urllib3.response import HTTPResponse

    original = threads.run_sync
    if getattr(original, '_dau_slot_ledger', False):
        return
    def timed(func, name):
        @wraps(func)
        def call(*args, **kwargs):
            with segment(name):
                return func(*args, **kwargs)
        return call

    stream_response = HTTPResponse.stream

    @wraps(stream_response)
    def stream(self, *args, **kwargs):
        response = stream_response(self, *args, **kwargs)
        if held.get() is None:
            yield from response
            return
        while True:
            with segment('wire_response'):
                try:
                    chunk = next(response)
                except StopIteration:
                    return
            yield chunk

    async def run_sync(func, *args, limiter=None, **kwargs):
        state = request.get()
        if state is None:
            return await original(func, *args, limiter=limiter, **kwargs)

        def timed(*values):
            slot = held.get()
            cpu = thread_time_ns()
            try:
                return func(*values)
            finally:
                slot['worker_cpu_ns'] = thread_time_ns() - cpu

        actual = limiter if limiter is not None else threads.current_default_thread_limiter()
        wrapped = TimedLimiter(actual, state)
        try:
            return await original(timed, *args, limiter=wrapped, **kwargs)
        finally:
            wrapped.cleanup()

    HTTPConnectionPool._get_conn = timed(HTTPConnectionPool._get_conn, 'pool_checkout')
    HTTPConnectionPool._make_request = timed(HTTPConnectionPool._make_request, 'wire_response')
    HTTPResponse.read = timed(HTTPResponse.read, 'wire_response')
    HTTPResponse.stream = stream
    run_sync._dau_slot_ledger = True
    threads.run_sync = run_sync


def defer_receipt(path, row):
    state = request.get()
    pending = state.get('read_receipts') if state is not None else None
    if pending is None or path.stem != state['request_id']:
        return False
    pending.setdefault(path, []).append(row)
    return True


def defer_event(kind, key, value):
    state = request.get()
    pending = state.get('spool_events') if state is not None else None
    if pending is None:
        return False
    pending.append((kind, key, value))
    return True


def offload_stdout(original):
    def observe(row):
        state = request.get()
        if state is None or state['phase'] not in ('CAL', 'CAL-BURST'):
            return original(row)
        key = state['request_id']
        if row['request_id'] != key or not defer_event('stdout_observation', key, row):
            raise ValueError('timed DAU stdout observation lacks its deferred owner')
    return observe


async def serve(app, scope, receive, send, directory, *, batch_receipts=False, spool=None, ingress=False):
    headers = [value.decode('ascii', 'ignore') for key, value in scope.get('headers', ()) if key == b'x-research-id']
    if len(headers) != 1 or not re.fullmatch('[0-9a-f]{32}', headers[0]):
        return await app(scope, receive, send)
    phases = [value.decode('ascii', 'ignore') for key, value in scope.get('headers', ()) if key == b'x-research-dau-phase']
    phase = phases[0] if len(phases) == 1 and phases[0] in TIMED_PHASES else None
    state = dict(request_id=headers[0], path=scope['path'], phase=phase, entered=monotonic_ns(), slots=[])
    if ingress and phase == 'CAL-BURST':
        state['ingress'] = dict(headers=scope.get('dau_ingress_headers_ns'), asgi=scope.get('dau_ingress_asgi_ns'))
        if 'dau_ingress_accepted_ns' in scope:
            state['ingress']['accepted'] = scope['dau_ingress_accepted_ns']
    queued = spool is not None and phase is not None
    if queued:
        state['spool_events'] = []
    if batch_receipts:
        state['read_receipts'] = {}

    async def flush():
        import asyncio
        from arm_f_observe import append_many

        # Request-local ownership. Durability still precedes the HTTP response,
        # but native statement instrumentation no longer fsyncs per statement.
        pending = state['read_receipts']
        start = monotonic_ns()
        while pending:
            path = next(iter(pending))
            rows = pending.pop(path)
            await asyncio.to_thread(append_many, path, rows)
        state['receipt_flush_ns'] = monotonic_ns() - start

    async def send_response(message):
        if batch_receipts and message['type'] == 'http.response.start' and state['read_receipts']:
            await flush()
        await send(message)

    token = request.set(state)
    try:
        return await app(scope, receive, send_response if batch_receipts else send)
    finally:
        request.reset(token)
        if batch_receipts:
            if state['read_receipts']:
                await flush()
            del state['read_receipts']
        state['finished'] = monotonic_ns()
        if queued:
            events = []
            estimate = 2048 + sum(1024 + 384 * len(slot['segments']) for slot in state['slots'])
            for kind, key, value in state.pop('spool_events'):
                if kind == 'sql':
                    if key in spool.sql:
                        continue
                    spool.sql.add(key)
                    estimate += 512 + 4 * len(value)
                else:
                    estimate += 4096  # small content-free metadata only
                events.append((kind, key, value))
            spool.offer(state, events, estimate)
        else:
            with (directory / 'slot-ledger.jsonl').open('a') as stream:
                stream.write(json.dumps(state, separators=(',', ':')) + '\n')


def exclusive(slot, start, end):
    """Clip to the clock window and de-overlap nested intervals by priority."""
    lo, hi = max(start, slot['start']), min(end, slot['end'])
    queue = max(0, min(end, slot['start']) - max(start, slot['queued']))
    result = dict(queued=queue, occupied=max(0, hi - lo), unclassified=0, **dict.fromkeys(PRIORITY, 0))
    if lo >= hi:
        return result
    spans = [(max(lo, item['start']), min(hi, item['end']), item['name']) for item in slot['segments']]
    spans = [(a, b, name) for a, b, name in spans if a < b and name in PRIORITY]
    points = sorted({lo, hi, *(x for a, b, _ in spans for x in (a, b))})
    for a, b in zip(points, points[1:]):
        parents = {name for first, last, name in spans if first <= a < last}
        result[next((name for name in PRIORITY if name in parents), 'unclassified')] += b - a
    return result


def request_rows(root):
    paths = sorted(root.glob('**/slot-ledger.jsonl'))
    result = {}
    for path in paths:
        with path.open() as stream:
            for line in stream:
                row = json.loads(line)
                key = row['request_id']
                if key in result:
                    raise ValueError('duplicate exact slot ledger request')
                result[key] = row
    return result


def aggregate(rows, start, end):
    from collections import Counter

    result = Counter()
    for row in rows:
        for slot in row['slots']:
            if 'end' not in slot:
                raise ValueError('unsettled handler slot cannot be banked')
            result.update(exclusive(slot, start, end))
    return dict(result)


def bank(root, live, session, windows):
    from arm_f_native import save
    from arm_satellite_sql import literal as q

    traces = request_rows(root / 'fanout-state')
    receipts = {}
    session.query('dau_slot_flush_native_log', 'SYSTEM FLUSH LOGS')
    for phase, clocks in windows.items():
        selected = [row for row in traces.values() if row['phase'] == phase]
        if not selected:
            raise ValueError('no handler timing for the offered calibration phase')
        for response_path in (live / 'responses').glob(f'{phase}-*.json'):
            if phase == 'CAL' and response_path.name.startswith('CAL-BURST-'):
                continue
            ids = json.loads(response_path.read_bytes())['request_ids']
            if len(ids) != 4 or any(key not in traces or traces[key]['phase'] != phase for key in ids):
                raise ValueError('complete feed lacks one or more exact handler traces')
        ids = sorted({item['query_id'] for row in selected for slot in row['slots'] for item in slot['segments'] if item['query_id']})
        native = {}
        for first in range(0, len(ids), 600):
            rows, _ = session.rows('dau_slot_native_statement_latencies',
                'SELECT query_id,toString(type) AS type,query_duration_ms,exception_code, '
                "toUnixTimestamp64Micro(query_start_time_microseconds) AS started_us, "
                "ProfileEvents['OSCPUWaitMicroseconds'] AS native_cpu_wait_us, "
                "ProfileEvents['OSIOWaitMicroseconds'] AS native_io_wait_us FROM system.query_log WHERE query_id IN ("
                + ','.join(map(q, ids[first:first+600])) + ") AND type IN ('QueryFinish','ExceptionBeforeStart','ExceptionWhileProcessing')")
            for row in rows:
                if row['query_id'] in native:
                    raise ValueError('ambiguous native terminal timing for request statement')
                native[row['query_id']] = row
        save(live / f'slot-native-{phase}.json', native)
        receipts[phase] = dict(clock=clocks, request_traces=len(selected),
            actual_window_ns=aggregate(traces.values(), clocks['start'], clocks['end']),
            whole_cohort_ns=aggregate(selected, 0, 2**63-1),
            cohort_worker_cpu_ns=sum(s.get('worker_cpu_ns', 0) for r in selected for s in r['slots']),
            cohort_receipt_flush_ns=sum(r.get('receipt_flush_ns', 0) for r in selected),
            native_statements=len(ids), native_missing=len(set(ids) - set(native)),
            native_wall_ms=sum(int(row['query_duration_ms']) for row in native.values()),
            native_cpu_wait_us=sum(int(row['native_cpu_wait_us']) for row in native.values()),
            native_io_wait_us=sum(int(row['native_io_wait_us']) for row in native.values()))
    save(live / 'slot-ledger-summary.json', receipts)
