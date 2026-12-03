"""Reduce stopped Atlanta py-spy archives without extracting private files."""
from collections import Counter
import json
from pathlib import Path
import re
import sys
import tarfile


SHARD = re.compile(r'run/cells/dau-sustain/live/burst-stack-(8[1-8])(?:\.txt|-status\.json)')


def classify(lines):
    counters = Counter()
    for line in lines:
        stack, raw_count = line.decode().rstrip('\n').rsplit(' ', 1)
        count = int(raw_count)
        if count <= 0:
            raise ValueError('invalid folded stack sample count')
        counters['all_threads'] += count
        # This launcher is the process main-thread root, unlike AnyIO and
        # read-spool threads under threading._bootstrap. Not an OS TID trace.
        if not (stack.startswith('_run_module_as_main ') and 'run (uvicorn/server.py:' in stack
                and 'run (asyncio/runners.py:' in stack):
            continue
        counters['loop'] += count
        if '_insert_log (app/middleware.py:' not in stack:
            continue
        counters['request_log'] += count
        if 'execute_data_insert (clickhouse_connect/' in stack:
            counters['clickhouse_insert'] += count
        if stack.rsplit(';', 1)[-1].startswith('readinto (socket.py:'):
            counters['socket_read_leaf'] += count
    if not counters['loop']:
        raise ValueError('no recognized Uvicorn main-thread samples')
    return dict(counters)


def profile(source):
    shards, status = {}, {}
    with tarfile.open(source, 'r|gz') as archive:
        for member in archive:
            match = SHARD.fullmatch(member.name)
            if not match:
                continue
            port = int(match[1])
            dest = shards if member.name.endswith('.txt') else status
            if not member.isfile() or port in dest:
                raise ValueError('nonregular or duplicate reader profile shard')
            with archive.extractfile(member) as stream:
                dest[port] = classify(stream) if dest is shards else json.load(stream)['exit']
    if set(shards) != set(range(81, 89)) or set(status) != set(shards) or any(status.values()):
        raise ValueError('require all eight successful reader profiles')
    total = Counter()
    for row in shards.values():
        total.update(row)
    return dict(workers=dict(sorted(shards.items())), samples=dict(total))


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('usage: dau_reader_stack_profile.py PRIVATE_ARCHIVE.tar.gz')
    print(json.dumps(profile(Path(sys.argv[1])), indent=2))
