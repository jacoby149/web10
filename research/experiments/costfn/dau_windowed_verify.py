"""Same-store old/new and all-reader HTTP gates before timed DAU admission."""

import asyncio
from datetime import UTC, datetime
import json
from pathlib import Path

from arm_f_http import HTTP
from arm_f_native import save
from costfn_task import ParityDivergence, digest, read
import dau_serving_bundle as serving
import dau_sustain_native_audit as native
from dau_sustain_reference import ordered_capture
from engagement_queries import capture
import engagement_cells as cells


def enabled(approval):
    return serving.enabled(approval) and approval.get('dau_windowed_preparation') is True


async def fetch(http, token, actor):
    routed = serving.read_port.set(serving.READ_PORTS[actor['index'] % len(serving.READ_PORTS)])
    try:
        return await http.sequence(token, actor['groups'], phase='preparation-verification')
    finally:
        serving.read_port.reset(routed)


def profile(http, sample, session, *, treatment):
    ids = sample['request_ids']
    request = ids[0]
    observation = http.observation(request)
    actual = observation.get('fanout', {}).get('prepare_path')
    if sample['path_mode'] != 'F_DOCUMENT_STREAM_V1' or (actual == 'windowed') != treatment:
        raise ValueError('comparison did not exercise the declared treatment')
    stages = []
    for identity in ids:
        path = http.root / 'F-stages' / (identity + '.jsonl')
        stages.extend((identity, json.loads(line)) for line in path.read_text().splitlines())
    proof = native.native_finishes(session, [row['query_id'] for _, row in stages])
    return dict(http_ms=sample['elapsed_ms'], phase_ms=observation['phases_ms'],
        statements=[dict(request_id=identity, stage=row['stage'], sql_sha256=row['sql_sha256'],
            **proof[row['query_id']]) for identity, row in stages])


def payload(sample):
    return {key: sample[key] for key in ('rows', 'followups')}


def exact(sample, banked, views):
    if payload(sample) != dict(rows=banked['rows'], followups=[*banked['followups'], views]):
        raise ParityDivergence(f"HTTP preparation parity differed for reader index {banked['profile']['index']}")


def compare_profiles(old, new):
    old_scans = [row for row in old['statements'] if row['stage'] == 'preparation' and int(row['read_rows']) >= 86_000_000]
    scans = [row for row in new['statements'] if row['stage'] in ('preparation', 'bounded_preparation')]
    if len(old_scans) != 4 or not any(row['stage'] == 'window_authority' for row in new['statements']):
        raise ValueError('comparison did not observe four baseline scans and the new canonical authority stage')
    if sum(row['stage'] == 'bounded_preparation' for row in scans) != 4 or any(int(row['read_rows']) > 2_000_000 for row in scans):
        raise ValueError('physical preparation gate failed: broad scan or missing bounded preparation statement')
    return {label: {'rows': sum(int(r['read_rows']) for r in rows), 'bytes': sum(int(r['read_bytes']) for r in rows)}
            for label, rows in [('old_four_scans', old_scans), ('new_preparation', scans)]}


def views(session, packets, label):
    bookend = native.views_bookend(session, packets, label)
    # Preserve the raw native receipts; the same exact count shapes as timed
    # acceptance are computed from canonical events, not the serving view.
    result = native.settled_views(bookend, bookend, datetime.now(UTC), append_only_verified=True)
    return bookend, result


async def baseline(root, session, packet):
    target = Path(root) / 'dau-preparation-baseline.json'
    oracle = digest(root / 'dau-reader-oracles/oracle-index.json')
    if target.exists():
        value = read(target)
        if value['oracle_index'] != oracle:
            raise ValueError('baseline oracle index changed')
        return value
    cell = cells.boot(root, 'dau-prepare-baseline', 'ordinary', 'uniform', aggregate=True, dau=True,
        dau_preparation_path='baseline')
    http = HTTP(cell, session, cell / 'http')
    http.capture = ordered_capture(capture(http.capture, True))
    actor = packet['profile']
    try:
        sample = await fetch(http, await http.login(actor['reader']), actor)
        bookend, expected = await asyncio.to_thread(views, session, {0: packet}, 'preparation_baseline')
        exact(sample, packet, expected[0])
        summary = await asyncio.to_thread(profile, http, sample, session, treatment=False)
        value = dict(oracle_index=oracle, response=payload(sample), profile=summary, canonical_views=bookend)
        save(target, value)
        return value
    finally:
        await http.close()
        cells.stop(root)


async def verify(root, session, http, packets, tokens, old, output):
    async def run(index):
        actor = packets[index]['profile']
        return await fetch(http, tokens[actor['reader']], actor)

    first = await run(0)
    first_actual = await asyncio.to_thread(profile, http, first, session, treatment=True)
    if payload(first) != old['response']:
        raise ParityDivergence('same-store single-reader old/new exact response mismatch')
    summary = compare_profiles(old['profile'], first_actual)
    save(output / 'preparation-comparison.json', dict(exact_ordered_parity='PASS', summary=summary,
        old=old['profile'], new=first_actual))
    print('[dau-preparation] single-reader ordered parity and scan gate PASS', flush=True)
    samples = {0: first}
    for start in range(1, len(packets), 4):
        indexes = range(start, min(start + 4, len(packets)))
        results = await asyncio.gather(*(run(index) for index in indexes), return_exceptions=True)
        for index, value in zip(indexes, results, strict=True):
            if isinstance(value, BaseException):
                raise value
            if http.observation(value['request_ids'][0]).get('fanout', {}).get('prepare_path') != 'windowed':
                raise ValueError('reader parity took the wrong preparation path')
            if value['rows'] != packets[index]['rows'] or value['followups'][:2] != packets[index]['followups']:
                raise ParityDivergence(f'HTTP rows or engagement differ for reader index {index}')
            samples[index] = value
    bookend, expected = await asyncio.to_thread(views, session, packets, 'preparation_windowed')
    for index in sorted(packets):
        exact(samples[index], packets[index], expected[index])
    save(output / 'preparation-oracle-parity.json', dict(exact_ordered_parity='PASS', readers=len(samples),
        independent_canonical_views=bookend, oracle_index=digest(root / 'dau-reader-oracles/oracle-index.json')))
    print('[dau-preparation] all 150 reader responses match exact ordered oracles', flush=True)
