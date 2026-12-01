"""Research-only server read receipts, drained after the calibration clock."""
import json
import os
from pathlib import Path
import queue
import re
import threading
import time


class Spool:
    def __init__(self, shard, shared, *, max_jobs=1536, max_bytes=96 * 1024**2):
        self.shard, self.shared = Path(shard), Path(shared)
        self.jobs = queue.Queue(maxsize=max_jobs)
        self.max_bytes = max_bytes
        self.accepted_bytes = self.written_bytes = self.accepted = self.written = self.lost = self.peak_bytes = 0
        self.error = None
        self.sql = set()
        threading.Thread(target=self.run, name='dau-read-spool', daemon=True).start()

    def offer(self, state, events, size):
        pending = self.accepted_bytes - self.written_bytes + size
        if self.error is not None or pending > self.max_bytes or self.jobs.full():
            self.lost += 1
            return
        self.accepted_bytes += size
        self.peak_bytes = max(self.peak_bytes, pending)
        self.accepted += 1
        self.jobs.put_nowait((state, events, size))

    def status(self):
        path = self.shard / 'read-spool-status.json'
        temporary = path.with_suffix('.tmp')
        temporary.write_text(json.dumps({key: getattr(self, key) for key in
            ('accepted', 'written', 'lost', 'peak_bytes', 'error')}))
        temporary.replace(path)

    def run(self):
        try:
            while not (self.shared / 'read-spool-release').exists():
                time.sleep(0.2)
            with (self.shard / 'read-spool.jsonl').open('x') as stream:
                last = None
                while True:
                    try:
                        state, events, size = self.jobs.get(timeout=0.2)
                    except queue.Empty:
                        stamp = self.accepted, self.written, self.lost
                        if last != stamp:
                            stream.flush()
                            os.fsync(stream.fileno())
                            self.status()
                            last = stamp
                        continue
                    stream.write(json.dumps([state, events], separators=(',', ':')) + '\n')
                    self.written += 1
                    self.written_bytes += size
        except Exception as error:
            self.error = type(error).__name__
            self.status()


def collect(cell, expected, *, timeout=300):
    """Do not reuse/drop duplicates; verify complete IDs before materializing."""
    from arm_f_native import save

    state = cell / 'fanout-state'
    (state / 'read-spool-release').touch(exist_ok=True)
    old = state / 'async-read-committed.json'
    committed = set(json.loads(old.read_bytes())) if old.exists() else set()
    expected = set(expected) | committed
    deadline = time.monotonic() + timeout
    paths = [state / 'read-workers' / str(i) for i in range(1, 9)]
    while time.monotonic() < deadline:
        receipts = [p / 'read-spool-status.json' for p in paths]
        rows = [json.loads(p.read_bytes()) for p in receipts if p.is_file()]
        if any(row['lost'] or row['error'] for row in rows):
            raise ValueError('nonblocking read evidence overflowed or its writer failed')
        if (len(rows) == 8 and all(row['accepted'] == row['written'] for row in rows)
                and sum(row['written'] for row in rows) >= len(expected)):
            break
        time.sleep(0.25)
    else:
        raise TimeoutError('read log drain did not reach complete custody')
    found = set()
    for path in paths:
        with (path / 'read-spool.jsonl').open() as stream:
            for line in stream:
                trace, events = json.loads(line)
                key = trace['request_id']
                if key not in expected or key in found or not re.fullmatch('[0-9a-f]{32}', key):
                    raise ValueError('unexpected or duplicate response receipt identity')
                found.add(key)
                if key in committed:
                    continue
                materialize(cell, state, key, trace, events)
    if found != expected:
        raise ValueError('read log drain missed response receipt identities')
    save(old, sorted(found))
    return rows


def materialize(cell, state, key, trace, events):
    stages = []
    for kind, name, value in events:
        if kind == 'sql' and re.fullmatch('[0-9a-f]{64}', name):
            path = cell / 'F-stages' / (name + '.sql')
            if not path.exists():
                path.write_text(value)
        elif name == key and kind == 'stage':
            stages.append(value)
        elif name == key and kind == 'request':
            with (state / 'requests' / (key + '.jsonl')).open('x') as stream:
                stream.write(json.dumps(value) + '\n')
        else:
            raise ValueError('unexpected deferred receipt shape')
    if not stages:
        raise ValueError('successful async read lacks native statement evidence')
    with (cell / 'F-stages' / (key + '.jsonl')).open('x') as stream:
        stream.writelines(json.dumps(row) + '\n' for row in stages)
    with (state / 'slot-ledger.jsonl').open('a') as stream:
        stream.write(json.dumps(trace) + '\n')
