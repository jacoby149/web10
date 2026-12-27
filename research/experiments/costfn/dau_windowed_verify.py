"""Same-store old/new and all-reader HTTP gates before timed DAU admission."""

import asyncio
from datetime import UTC, datetime
import json
from pathlib import Path

from arm_f_http import HTTP
from arm_f_native import save
from costfn_task import ParityDivergence, digest, read
from dau_direct_tallies import DIRECT_PATH, enabled
import dau_serving_bundle as serving
import dau_sustain_native_audit as native
from dau_sustain_reference import ordered_capture
from engagement_queries import capture
import engagement_cells as cells


def enabled(approval):
    return serving.enabled(approval) and approval.get('dau_windowed_preparation') is True


async def fetch(http, token, actor):
    ports = serving.ports(serving.headroom_enabled(http.session.operation)) if hasattr(http, 'session') else serving.READ_PORTS
    routed = serving.read_port.set(ports[actor['index'] % len(ports)])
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


async def verify(root, session, http, packets, tokens, old, output, *, comparison=None):
    if getattr(session, 'operation', {}).get('dau_slot_parity_direct') is True:
        from dau_sustain_scope_transport import connect

        with connect(session) as direct:
            return await verify_pages(root, session, http, packets, tokens, old, output,
                comparison=comparison, view_session=direct)
    return await verify_pages(root, session, http, packets, tokens, old, output, comparison=comparison, view_session=session)


async def verify_pages(root, session, http, packets, tokens, old, output, *, comparison, view_session):
    verified = []
    direct = enabled(getattr(session, 'operation', {}))
    if direct and (old is not None or comparison is not None):
        raise ValueError('direct tallies do not use the historical preparation comparison')
    for index, packet in sorted(packets.items()):
        actor = packet['profile']
        sample = await fetch(http, tokens[actor['reader']], actor)
        path = http.observation(sample['request_ids'][0]).get('fanout', {})
        if direct and (path.get('path') != DIRECT_PATH or sample['path_mode'] != DIRECT_PATH):
            raise ValueError('reader parity did not exercise the explicit tally path')
        if not direct and path.get('prepare_path') != 'windowed':
            raise ValueError('reader parity took the wrong preparation path')
        if index == 0 and (old is not None or comparison is not None):
            if comparison is None:
                actual = await asyncio.to_thread(profile, http, sample, session, treatment=True)
                if payload(sample) != old['response']:
                    raise ParityDivergence('same-store single-reader old/new exact response mismatch')
                summary = compare_profiles(old['profile'], actual)
                comparison = dict(exact_ordered_parity='PASS', summary=summary, old=old['profile'], new=actual)
            save(output / 'preparation-comparison.json', comparison)
            print('[dau-preparation] single-reader ordered parity and scan gate PASS', flush=True)
        # The main HTTP query records a delivery. A later reader can legitimately
        # increase this reader's counts on their shared posts. Observe the raw
        # canonical state immediately, with no other reader or writer in flight.
        bookend, expected = await asyncio.to_thread(views, view_session, {index: packet}, f'preparation_windowed_{index}')
        exact(sample, packet, expected[index])
        verified.append(dict(reader_index=index, request_ids=sample['request_ids'], independent_canonical_views=bookend))
        save(output / 'preparation-oracle-progress.json', dict(verified=verified))
    operation = getattr(session, 'operation', {})
    directory = 'dau-diverse-900-oracles' if operation.get('dau_diverse_readers') else 'dau-reader-oracles'
    save(output / 'preparation-oracle-parity.json', dict(exact_ordered_parity='PASS', readers=len(verified),
        verified=verified, oracle_index=digest(root / directory / 'oracle-index.json')))
    print(f'[dau-preparation] all {len(verified)} reader responses match exact ordered oracles', flush=True)


def snapshot_restore_proof(root, approval):
    seal_file = root / 'dau-prepared-snapshot-seal.json'
    seal = read(seal_file)
    value = read(root / 'dau-prepared-snapshot-restore.json')
    expected_counts = value['canonical_counts_before']
    if approval.get('dau_defer_stdout') is True and not approval.get('dau_api_log_writer'):
        from dau_slot_portable import DIRECT_REFRESH_SHA

        prior = root / 'dau-prior-direct-refresh.json'
        current = read(root / 'dau-delivery-refresh.json')
        rebind = read(root / 'dau-stdout-refresh-rebind.json')
        if (digest(prior) != DIRECT_REFRESH_SHA or rebind['original'] != read(prior) or rebind['rebound'] != current
                or (current['host'], current['seal'], current['rows'], current['started_utc']) != (
                    approval['droplet_id'], digest(seal_file), 3135, rebind['original']['started_utc'])
                or any(proof.get('type') != 'QueryFinish' or int(proof['exception_code']) != 0
                    for proof in (rebind['sealed_event_census'], current['proof']))):
            raise ValueError('stdout arm lacks native proof of the exact archived delivery append')
        expected_counts = [dict(row, events=row['events'] + current['rows']) for row in expected_counts]
    if (value['host'] != approval['droplet_id'] or value['seal_sha256'] != digest(seal_file)
            or value['effective_profile'] != serving.HEADROOM or value['snapshot_id'] == '255003176'
            or int(value['snapshot_id']) <= 0 or value['restore_action_status'] != 'completed'
            or value['canonical_counts_after'] != expected_counts
            or value['census_match'] is not True or seal['readers'] != 150
            or seal['oracle_index_sha256'] != digest(root / 'dau-reader-oracles/oracle-index.json')
            or seal['selection_sha256'] != digest(root / 'dau-diverse-reader-selection.json')
            or seal['cell_bundle_sha256'] != digest(root / 'dau-cell-bundle.json')):
        raise ValueError('matching restored prepared snapshot is required before calibration')
    if approval.get('dau_prepared_snapshot_id') is not None:
        if (str(value['snapshot_id']) != approval['dau_prepared_snapshot_id']
                or digest(root / 'dau-replay-cell-bundle.json') != value['replay_bundle_sha256']
                or digest(root / 'dau-replay-composition.json') != value['replay_composition_sha256']):
            raise ValueError('restored identity does not bind the successor serving receipts')
    return value


def repair_report(root, failure, comparison):
    report_file = root / 'dau-oracle-clock-repair.json'
    report = read(report_file)
    stopped = read(failure)
    failed = stopped['attempts'][-1]
    if (stopped['status'] != 'PARITY_DIVERGENCE' or failed['active_step'] != 'diverse-http'
            or not failed['failure']['failure_message'].startswith('HTTP preparation parity differed for reader index ')
            or int(failed['failure']['failure_message'].split()[-1]) != report['reader_index']
            or report['failure_sha256'] != digest(failure) or report['comparison_sha256'] != digest(comparison)
            or read(comparison)['exact_ordered_parity'] != 'PASS' or report['calibration_offers'] != 0
            or report['original_request_matches_exact_canonical_at_its_cutoff'] is not True
            or report['later_raw_deliveries'] < 1 or len(report['offhost_archive_sha256']) != 64):
        raise ValueError('only an archived oracle-clock mismatch can enter the verification-only successor')
    return report_file, report
