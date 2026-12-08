"""Recorded concurrency configuration for the isolated DAU utilization replay."""

import json
import os
from pathlib import Path
import resource
from contextvars import ContextVar

from dau_sizing import ARMS, for_record as sizing


READ_PORTS = (6101, 6102, 6103, 6104)
HEADROOM_PORTS = tuple(range(6101, 6109))
# The inherited admission bytes are immutable; this name records which
# configuration actually executes under the subsequent operator direction.
HEADROOM_ADMISSION = 'reader-headroom-v1'
HEADROOM = 'reader-4x64-v2'
EIGHT = 'reader-8x16-v3'
EIGHT32 = 'reader-8x32-v1'
EIGHT_PROFILES = (EIGHT, EIGHT32)
SIXTEEN = 'reader-16x8-v1'
SIZING_PROFILES = {arm.profile: arm for arm in ARMS.values()}
REPLAY_PROFILES = (*EIGHT_PROFILES, SIXTEEN, *SIZING_PROFILES)
SLOT_COMPARISON = 'atlas-8x16-vs-8x32-v1'
GIB = 1024**3
SLOT_API_BYTES = 4 * GIB
SLOT_EXPANDED = 'atlas-32-80-74-v1'
SLOT_EXPANDED_CAPS = dict(api_bytes=32 * GIB, container_bytes=80 * GIB, server_bytes=74 * GIB)
COMPACT_CAPS = dict(api_bytes=4 * GIB, container_bytes=22 * GIB, server_bytes=16 * GIB, minio_bytes=GIB // 2)
REBALANCED_CAPS = dict(api_bytes=8 * GIB, container_bytes=18 * GIB, server_bytes=14 * GIB, minio_bytes=GIB // 2)
READ_TOKENS = 5
WRITE_TOKENS = 4
ENGINE_THREADS = 1
ENGINE_CONCURRENCY = 40
MERGE_POOL = 8
ENGINE_NOFILE = 262144
DRIVER_NOFILE = 65536
POOL_KEEPALIVE = 16
READ_PATHS = ('/v3/query', '/v3/contentViews')
MERGE_THRESHOLDS = {
    'number_of_free_entries_in_pool_to_execute_mutation': 4,
    'number_of_free_entries_in_pool_to_execute_optimize_entire_partition': 4,
    'number_of_free_entries_in_pool_to_lower_max_size_of_merge': 8,
}
read_port = ContextVar('dau_read_port', default=None)


def enabled(approval):
    return (approval.get('purpose') == 'DAU_SUSTAINED_CONTRACT_RATE'
        and approval.get('dau_overnight') is True and approval.get('dau_calibration_utilization') is True)


def expanded_slot_memory(approval):
    if approval.get('dau_slot_memory') is None:
        return False
    if (approval['dau_slot_memory'] != SLOT_EXPANDED or approval.get('dau_slot_arm') != 'treatment'
            or approval.get('dau_serving_profile') != EIGHT32 or approval.get('dau_slot_comparison') != SLOT_COMPARISON
            or not approval.get('dau_portable_64')
            or any(approval.get('dau_envelope', {}).get(key) != cap for key, cap in SLOT_EXPANDED_CAPS.items())):
        raise ValueError('expanded memory requires the exact portable 8x32 envelope')
    return True


def compact_caps(value):
    return REBALANCED_CAPS if value.get('dau_memory_rebalance') is True else COMPACT_CAPS


def headroom_enabled(approval):
    selected = approval.get('dau_serving_profile')
    if selected is None:
        return False
    if selected not in (HEADROOM_ADMISSION, HEADROOM, *REPLAY_PROFILES) or not enabled(approval) or approval.get('dau_windowed_preparation') is not True:
        raise ValueError('reader headroom requires the admitted windowed DAU cell')
    if selected in REPLAY_PROFILES and approval.get('dau_prepared_snapshot_id') != '257042090':
        raise ValueError('the eight-worker profiles require the admitted prepared snapshot')
    shape = sizing(approval)
    if shape is not None or selected in SIZING_PROFILES:
        if (shape is None or shape.profile != selected or not approval.get('dau_portable_64')
                or any(approval.get('dau_envelope', {}).get(k) != v for k, v in shape.caps.items())):
            raise ValueError('sizing read workers require their exact peak envelope and portable replay')
        return selected
    arm = approval.get('dau_slot_arm')
    if selected == SIXTEEN and (approval.get('dau_peak_only') is not True
            or not approval.get('dau_portable_64') or approval.get('dau_envelope') is None
            or any(approval['dau_envelope'].get(k) != v for k, v in compact_caps(approval).items()) or arm is not None):
        raise ValueError('16x8 requires the exact peak-only compact replay')
    expanded = expanded_slot_memory(approval)
    if arm is not None or selected == EIGHT32:
        if (not approval.get('dau_portable_64') or approval.get('dau_slot_comparison') != SLOT_COMPARISON
                or approval.get('dau_envelope', {}).get('api_bytes') != (SLOT_EXPANDED_CAPS['api_bytes'] if expanded else SLOT_API_BYTES)
                or {'control': EIGHT, 'treatment': EIGHT32}.get(arm) != selected):
            raise ValueError('slot comparison requires exact portable arm and shared API memory cap')
    return selected if selected in REPLAY_PROFILES else HEADROOM


def ports(headroom=False):
    if headroom in SIZING_PROFILES:
        return tuple(range(6101, 6101 + SIZING_PROFILES[headroom].workers))
    if headroom == SIXTEEN:
        return tuple(range(6101, 6117))
    return HEADROOM_PORTS if headroom in EIGHT_PROFILES else READ_PORTS


def selected_worker_profile():
    selected = os.environ.get('DAU_SERVING_PROFILE')
    if selected is None:
        return False
    if selected not in (HEADROOM, *REPLAY_PROFILES):
        raise ValueError('unknown DAU worker profile')
    return selected


def pool_size(headroom, role):
    if role == 'read' and (headroom == SIXTEEN or headroom in SIZING_PROFILES):
        return 16
    if role == 'read' and headroom:
        return 32 if headroom in EIGHT_PROFILES else 128
    return POOL_KEEPALIVE


def engine_concurrency(headroom):
    return 256 if headroom else ENGINE_CONCURRENCY


def driver_limit():
    soft, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
    if hard != resource.RLIM_INFINITY and hard < DRIVER_NOFILE:
        raise ValueError('owned driver hard descriptor ceiling is below bundle requirement')
    if soft != resource.RLIM_INFINITY and soft < DRIVER_NOFILE:
        resource.setrlimit(resource.RLIMIT_NOFILE, (DRIVER_NOFILE, hard))
    return dict(soft=resource.getrlimit(resource.RLIMIT_NOFILE)[0], hard=hard)


def engine_xml(headroom=False):
    return f'''<clickhouse>
  <max_concurrent_queries>{engine_concurrency(headroom)}</max_concurrent_queries>
  <background_pool_size>{MERGE_POOL}</background_pool_size>
  <background_merges_mutations_concurrency_ratio>2</background_merges_mutations_concurrency_ratio>
  <merge_tree>
    <number_of_free_entries_in_pool_to_execute_mutation>4</number_of_free_entries_in_pool_to_execute_mutation>
    <number_of_free_entries_in_pool_to_execute_optimize_entire_partition>4</number_of_free_entries_in_pool_to_execute_optimize_entire_partition>
    <number_of_free_entries_in_pool_to_lower_max_size_of_merge>8</number_of_free_entries_in_pool_to_lower_max_size_of_merge>
  </merge_tree>
</clickhouse>
'''


def worker_layout(headroom=False):
    slots = 8 if headroom in SIZING_PROFILES else {EIGHT: 16, EIGHT32: 32, SIXTEEN: 8}.get(headroom, 64 if headroom else READ_TOKENS)
    return [(80, 'write', WRITE_TOKENS), *[(number, 'read', slots) for number in range(81, 81 + len(ports(headroom)))]]


def write_public_config(path, text):
    path = Path(path)
    path.write_text(text)
    path.chmod(0o444)


def configure_engine(root, session, *, headroom=False):
    """Restart only the owned engine with the bundle; do not rebuild tables."""
    from arm_f_infrastructure import CANONICAL_TABLES
    from arm_f_native import save
    import engagement_certificates
    import restore_dataset
    import restore_realism as restore

    root = Path(root)
    engagement_certificates.verify(root)
    before = root / 'dau-serving-bundle-engine-before.json'
    if not before.exists():
        values, query_id = session.rows('dau_bundle_before_server_settings', "SELECT name,value FROM system.server_settings WHERE name IN "
            "('max_concurrent_queries','background_pool_size','background_merges_mutations_concurrency_ratio')")
        save(before, dict(rows=values, query_id=query_id, native=session.native(query_id)))
    overlays = Path(json.loads((root / 'restore.json').read_bytes())['overlay'])
    original = json.loads(overlays.read_bytes())
    clickhouse = original['services']['clickhouse']
    config = root / 'dau-serving-bundle.xml'
    write_public_config(config, engine_xml(headroom))
    profile = root / 'dau-serving-profile.xml'
    write_public_config(profile, f'<clickhouse><profiles><default><max_threads>{ENGINE_THREADS}</max_threads>'
        '</default></profiles></clickhouse>\n')
    target = '/etc/clickhouse-server/config.d/dau-serving-bundle.xml'
    mount = str(config.resolve()) + ':' + target + ':ro'
    if mount not in clickhouse['volumes']:
        clickhouse['volumes'].append(mount)
    profile_mount = str(profile.resolve()) + ':/etc/clickhouse-server/users.d/dau-serving-profile.xml:ro'
    if profile_mount not in clickhouse['volumes']:
        clickhouse['volumes'].append(profile_mount)
    clickhouse['ulimits'] = {'nofile': {'soft': ENGINE_NOFILE, 'hard': ENGINE_NOFILE}}
    save(overlays, original)
    restore.command(session.compose, session.env, 'up', '-d', '--no-deps', 'clickhouse', timeout=180)
    restore_dataset.wait_for(lambda: restore.server_ready(session.compose, session.env), 'owned DAU bundle engine')
    for table in (*CANONICAL_TABLES, 'engagement_documents', 'pairs_refs', 'pairs_refs_fat', 'billboard_pin_refs'):
        session.query('dau_bundle_refreeze_' + table, 'SYSTEM STOP MERGES ' + table)
    rows, _ = session.rows('dau_bundle_engine_readback', "SELECT name,value FROM system.server_settings WHERE name IN "
        "('max_concurrent_queries','background_pool_size','background_merges_mutations_concurrency_ratio')")
    actual = {row['name']: int(row['value']) for row in rows}
    if actual != {'max_concurrent_queries': engine_concurrency(headroom), 'background_pool_size': MERGE_POOL,
            'background_merges_mutations_concurrency_ratio': 2}:
        raise ValueError('live ClickHouse concurrency settings differ from the DAU bundle')
    rows, _ = session.rows('dau_bundle_merge_tree_readback', 'SELECT name,value FROM system.merge_tree_settings WHERE name IN ('
        + ','.join(repr(name) for name in MERGE_THRESHOLDS) + ')')
    thresholds = {row['name']: int(row['value']) for row in rows}
    profile_threads = restore.query(session.compose, session.env, "SELECT value FROM system.settings WHERE name='max_threads'").strip()
    if thresholds != MERGE_THRESHOLDS or profile_threads != str(ENGINE_THREADS):
        raise ValueError('live ClickHouse profile or merge thresholds differ from the DAU bundle')
    envelope = session.verify_envelope()
    certificate = engagement_certificates.verify(root)
    save(root / 'dau-serving-bundle-engine.json', dict(server_settings=actual, merge_tree_settings=thresholds,
        event_merges_active=True, default_profile_threads=int(profile_threads), envelope=envelope,
        verified_generation=certificate['canonical_generation']))


def worker_pids(descriptors, *, proc=Path('/proc'), headroom=False):
    """Resolve each real Uvicorn process within the owned API cgroup."""
    result = {}
    for row in descriptors:
        pid = row['pid']
        try:
            argv = (proc / str(pid) / 'cmdline').read_bytes().split(b'\0')
        except FileNotFoundError:
            continue
        if b'dau_sustain_cell:application' not in argv or b'--port' not in argv:
            continue
        port = int(argv[argv.index(b'--port') + 1])
        if port in result:
            raise ValueError('duplicate live DAU worker port')
        result[port] = pid
    if set(result) != {port for port, _, _ in worker_layout(headroom)}:
        raise ValueError('live DAU worker layout differs from the serving bundle')
    return result


def local_worker_port():
    return int(os.environ['DAU_WORKER_PORT']) if os.environ.get('DAU_BUNDLE_ACTIVE') == '1' else None


def worker_route(role, method, path):
    if (method, path) == ('GET', '/docs'):
        return True
    routes = {'read': READ_PATHS, 'write': ('/v3/login', '/v3/create'),
              None: (*READ_PATHS, '/v3/login', '/v3/create')}
    return method == 'POST' and path in routes[role]
