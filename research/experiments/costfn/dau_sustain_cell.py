"""Admitted research-only indexed cell with scoped, journaled publication."""

from contextvars import ContextVar
from functools import lru_cache
import hashlib
import json
import os
from pathlib import Path

from fastapi import HTTPException
from starlette.responses import JSONResponse
import sqlglot
from sqlglot import exp

import arm_f_infrastructure as infrastructure
import arm_f_prepare
from arm_f_prepare import inside_batched_prepare
from arm_satellite_sql import literal as q
import dau_sustain_cell_policy as policy
from dau_sustain_candidate import cached_candidate
from dau_sustain_compiled_cache import memoize_sql
from dau_sustain_scope_proof import checked_route
from dau_serving_bundle import worker_route
import engagement_composition_api as composition
import engagement_tally_queries as tallies


e = composition.e
f, p = e.f, e.p
bundle = json.loads(Path(os.environ['DAU_CELL_BUNDLE']).read_bytes())
proof, writers = bundle['scope_proof'], bundle['writers']
allowed = policy.validate(f.admission, proof, writers)
if (bundle['host_id'] != p.host or bundle['task_id'] != f.admission['costfn_task_id']
        or proof['binding']['copy_hash'] != e.proof['parts_sha256']
        or proof['binding']['canonical_generation'] != p.counts['canonical_generation']
        or f.generation() != p.counts['canonical_generation']
        or {group for row in proof['routes'].values() for group in row['groups']} - set(f.build['group_members'])):
    raise RuntimeError('DAU cell does not match certified canonical source, scopes and fanout classification')


def authority_parts():
    # Only the two canonical publication tables may append. A create through
    # this cell cannot change grants, existing docs or selected Following links.
    tables = sorted(set(infrastructure.CANONICAL_TABLES) - {'documents', 'doc_groups'})
    rows = p.run("SELECT table,name,rows,data_version FROM system.parts WHERE database='web10' AND active AND table IN ("
        + ','.join(map(q, tables)) + ') ORDER BY table,name')
    return hashlib.sha256(json.dumps(rows, sort_keys=True, default=str).encode()).hexdigest()


authority = authority_parts()
composition.tally.receipt['parts_sha256'] = proof['parts_sha256']
ordinary_compile = p.compile_query
stock_documents = p._compile
ordinary_publish = f.documents.create_as
inside_publication = ContextVar('dau_authorized_publication', default=False)
no_app_cache = f.admission.get('dau_no_app_cache') is True


def cache_event(kind, status, amount=1):
    current = p.observer.current.get()
    if current is not None:
        counters = current.setdefault('dau_derived_cache', {})
        name = kind + ':' + status
        counters[name] = counters.get(name, 0) + amount


tally_renderer = tallies.main
if f.admission.get('dau_rust_tally') is not None:
    from dau_rust_tally import enabled, renderer

    rust_mode = enabled(f.admission)
    if os.environ.get('DAU_WORKER_ROLE') == 'read':
        tally_renderer = renderer(tallies.main, cache_event, rust_mode)
render_tallied_main = tally_renderer if no_app_cache else memoize_sql(tally_renderer)


cache = None
if f.admission.get('dau_query_cache') is not None:
    from dau_shared_cache import TAG, SharedCache, resolution
    from dau_query_forms import form_compiler
    import dau_windowed_preparation as windowed

    if f.admission['dau_query_cache'] != TAG or f.admission.get('dau_prepared_snapshot_id') != '257042090':
        raise ValueError('shared forms require their explicit sealed research admission')
    if f.admission.get('dau_valkey_cache') is True:
        from dau_valkey_cache import ValkeyCache

        cache = ValkeyCache()
    else:
        cache = SharedCache(f._observation_root / 'dau-derived-cache.sqlite3', initialize=False)


def scope_version(reader=None):
    current = p.observer.current.get()
    active = current.get('dau_scope_version') if current is not None else None
    if active is not None and (reader is None or reader == active[2]):
        return active


def lookup_route(reader, route, readable, ids):
    return checked_route(proof, reader, route, readable, ids)


@lru_cache(maxsize=192)
def followup_shape(compiled):
    tree = sqlglot.parse_one(compiled, read='clickhouse')
    source = tree.args.get('from_')
    service = source.this.name if source and isinstance(source.this, exp.Table) else None
    if service in ('reactions', 'comments') and any(list(x.find_all(exp.AggFunc)) for x in tree.expressions):
        return service, tuple(e.queries.literal_targets(tree))
    return None


@memoize_sql
def render_followup(compiled, service, route, ids, uniform):
    return tallies.stored(sqlglot.parse_one(compiled, read='clickhouse'), service, route, ids, uniform=uniform)


def certify(reader):
    if reader not in proof['routes']:
        return False, 'unbuilt_reader'
    current = p.observer.current.get()
    live = authority_parts()
    fresh = live == authority
    if current is not None:
        current['dau_authority_parts_match'] = fresh
        if cache is not None:
            epoch = cache.observe_version(live)
            if epoch is None and f.admission.get('dau_valkey_cache') is True:
                cache_event('valkey', 'version_unavailable')
            current['dau_scope_version'] = (epoch, live, reader) if fresh and epoch is not None else None
    return fresh, 'uncertified_authority'


def scope_for(label, reader, readable):
    packet = proof['routes'].get(reader, {}).get('routes', {}).get(label)
    if not packet:
        raise ValueError('missing certified DAU scope')
    sample = next(iter(packet.values()))['verified_ids']
    return next(iter(lookup_route(reader, label, readable, sample).values()))


def main(compiled, pointers, profiles, scope):
    current = p.observer.current.get()
    actual = next(row for row in reversed(current['fanout_scopes']) if row['is_main'])
    routing = lookup_route(actual['reader'], 'main', actual['readable'], [row['doc_id'] for row in pointers])
    current['engagement_tally_scopes'] = sorted(set(routing.values()))
    return render_tallied_main(compiled, pointers, profiles, scope, routing, uniform=e.uniform, table=e.table)


def compile_query(*args, **kwargs):
    compiled = p._compile(*args, **kwargs)
    shape = followup_shape(compiled)
    if shape is None:
        return ordinary_compile(*args, **kwargs)  # Canonical prepare subreads retain the existing compiler.
    service, ids = shape
    reader = kwargs.get('member_key', args[2] if len(args) > 2 else 'anon')
    readable = args[1] if len(args) > 1 else kwargs['readable_groups_by_service']
    route = lookup_route(reader, service, readable, ids)[service]
    p.observer.current.get()['engagement_tally_scopes'] = [route]
    return render_followup(compiled, service, route, ids, e.uniform)


def publish(request, data, real_author, client_id, **kwargs):
    context = f.context.get()
    try:
        if cache is not None:
            # No scope writer is exposed in this cell. The publication owner
            # observes the canonical policy generation, never bumps on posts.
            cache.observe_version(authority_parts())
        payload = f.payload(data)
        doc = policy.publication(bundle['run_id'], real_author, allowed, payload,
            (context or {}).get('operation_id'), has_origin=bool(request.headers.get('origin')), delegated=bool(client_id))
        slot = int(payload['body']['text'].removeprefix('dau sustain '))
        if slot >= bundle['writer_slot_cap'] or writers['actors'][slot % len(writers['actors'])]['reader'] != real_author:
            raise ValueError('publication does not match the frozen writer rotation')
        # Check by doc ID (not just author) because attachments are keyed by ID.
        current = p.observer.current.get() or {}
        result = f.original_query('SELECT doc_id FROM documents WHERE doc_id=' + q(doc) + ' LIMIT 1',
            settings={'log_comment': 'F_WRITE:' + current['request_id']})
        if result.result_rows:
            raise ValueError('publication would reuse a canonical attachment identity')
    except ValueError as error:
        raise HTTPException(403, str(error)) from error
    # Original current token/group authorization, exact_target check, journal,
    # native create and fanout/index reconciliation all remain in effect.
    return ordinary_publish(request, data, real_author, client_id, **{**kwargs, 'exact_targets': True})


f.read_certificate = certify
if f.admission.get('dau_candidate_batch') is not None:
    from dau_candidate_batch import initial
    from dau_serving_bundle import REPLAY_PROFILES, headroom_enabled

    if (f.admission['dau_candidate_batch'] != 'initial-union-v1' or (cache is None and not no_app_cache) or not f._windowed_prepare
            or headroom_enabled(f.admission) not in REPLAY_PROFILES):
        raise ValueError('initial candidate batching requires a sealed eight-worker shared-cache cell')
    f.initial_candidate_batch = initial
    f.observation.FIELDS += ('dau_initial_candidate_batches',)
if no_app_cache:
    import dau_windowed_preparation as windowed

    if cache is not None:
        raise ValueError('cache-off arm must not open the shared cache')
    followup_shape = followup_shape.__wrapped__
    render_followup = render_followup.__wrapped__
    for name in ('query_shape', 'page_shape', 'authority_lookup', 'prepare_lookup'):
        setattr(windowed, name, getattr(windowed, name).__wrapped__)
    # The candidate batch and canonical early authority check stay in place.
    f.early_scope_certificate = certify
else:
    f.candidate = cached_candidate(f.candidate)
    p._compile = memoize_sql(p._compile)
    e.uniform_sql = memoize_sql(e.uniform_sql)
e.use_uniform_copy = lambda: (e.uniform and not inside_publication.get() and not
    (f._windowed_prepare and inside_batched_prepare.get()))
if cache is not None:
    f.early_scope_certificate = certify

    def shared(label, fn):
        if f.admission.get('dau_forms_only') is True:
            def uncached(*args, **kwargs):
                cache_event('resolution:' + label, 'bypassed')
                return fn(*args, **kwargs)
            return uncached
        return resolution(cache, scope_version, cache_event, label, fn)

    f.observation.FIELDS += ('dau_derived_cache',)
    p._compile = form_compiler(p._compile, cache, scope_version, cache_event, inside_batched_prepare.get)
    f.candidate = shared('candidate', f.candidate)
    windowed.authority_lookup = shared('authority-sql', windowed.authority_lookup)
    arm_f_prepare.prepare_resolution = shared('prepare-sql', windowed.prepare_lookup)
    render_tallied_main = shared('main-sql', render_tallied_main)
    render_followup = shared('followup-sql', render_followup)
    e.uniform_sql = shared('uniform-sql', e.uniform_sql)
    lookup_route = shared('route', lookup_route)
p.scope_for = scope_for
p.serve.main_sql = main
p.compile_query = compile_query
f.documents.create_as = publish

if f.admission.get('dau_direct_tallies') is True:
    import app.settings as node_settings
    from dau_direct_tallies import DIRECT_PATH, PAGE_SQL
    from dau_direct_tally_engine import check_result, compile_page, needed

    if (node_settings.QUERY_EVAL_NO_POLICY or node_settings.QUERY_EVAL_STUB_EXECUTE
            or f.admission.get('dau_rust_tally') is not None):
        raise RuntimeError('direct tallies require live policy and no legacy renderer')

    sq = p.observer.safe_query
    stock_services, stock_execute = sq.query_services, p.ch.execute_query
    direct_pending = ContextVar('dau_direct_tally_pending', default=None)

    def direct_services(sql, allowed_services=None, *, group_meta=False):
        if sql != PAGE_SQL:
            return stock_services(sql, allowed_services, group_meta=group_meta)
        if group_meta:
            raise sq.UnsafeQueryError('the direct-tally fixture does not include group metadata')
        return needed(allowed_services)

    def direct_compile(sql, readable, *args, **kwargs):
        if sql != PAGE_SQL:
            return stock_documents(sql, readable, *args, **kwargs)
        reader = kwargs.get('member_key')
        result, ids = compile_page(sql, reader=reader, allowed=kwargs.get('allowed_services'),
            readable=readable, proof=proof, certify=lambda key: certify(key)[0],
            compile_documents=stock_documents)
        direct_pending.set((result, reader, ids))
        return result

    def direct_execute(sql, settings=None):
        pending = direct_pending.get()
        if pending is None or pending[0] != sql:
            return stock_execute(sql, settings=settings)
        direct_pending.set(None)
        columns, rows = stock_execute(sql, settings=settings)
        try:
            check_result(columns, rows, pending[2])
            if not certify(pending[1])[0]:
                raise sq.UnsafeQueryError('direct-tally authority changed during the read')
        except sq.UnsafeQueryError as exc:
            raise HTTPException(status_code=403, detail=str(exc)) from exc
        current = p.observer.current.get()
        if current is not None:
            current['fanout'] = {'path': DIRECT_PATH, 'canonical_body_reads': True}
        return columns, rows

    sq.query_services = direct_services
    p.observer.original_compile = direct_compile
    p.ch.execute_query = direct_execute

observe_utilization = None
slot_ledger = None
read_spool = None
if f.admission.get('dau_slot_ledger') and os.environ.get('DAU_WORKER_ROLE') == 'read':
    from app.v3.endpoints import query as query_endpoint
    from starlette.responses import JSONResponse
    import dau_slot_ledger as slot_ledger

    def timed_call(original, name):
        from functools import wraps

        @wraps(original)
        def call(*args, **kwargs):
            with slot_ledger.segment(name):
                return original(*args, **kwargs)
        return call

    slot_ledger.install()
    if f.admission.get('dau_slot_async_read_receipts') is True:
        from dau_read_spool import Spool

        read_spool = Spool(f.ROOT, f._observation_root)
    if f.admission.get('dau_defer_stdout') is True:
        import research_api

        if read_spool is None or not f.admission.get('dau_direct_ingress'):
            raise ValueError('deferred stdout requires the direct ingress read spool')
        research_api.request_observer = slot_ledger.offload_stdout(research_api.request_observer)
    query_endpoint._serialize_row = timed_call(query_endpoint._serialize_row, 'serialization')
    query_endpoint._prepare_rows = timed_call(query_endpoint._prepare_rows, 'response_assembly')
    JSONResponse.render = timed_call(JSONResponse.render, 'serialization')
    if cache is not None:
        cache.obtain = timed_call(cache.obtain, 'cache_access')
if f.admission.get('dau_calibration_utilization') is True:
    from dau_calibration_diagnostics import api_observer

    f.observation.FIELDS += ('phases_ms', 'unattributed_handler_ms')
    from dau_serving_bundle import local_worker_port

    observe_utilization = api_observer(f._observation_root, p.ch._get_client, port=local_worker_port())


async def application(scope, receive, send):
    if scope['type'] == 'http':
        if 'dau_ingress_headers_ns' in scope:
            from time import monotonic_ns

            scope['dau_ingress_asgi_ns'] = monotonic_ns()
        method, path = scope['method'], scope['path']
        if not worker_route(os.environ.get('DAU_WORKER_ROLE'), method, path):
            return await JSONResponse({'detail': 'route is outside this admitted DAU worker'}, status_code=403)(scope, receive, send)
        if observe_utilization is not None:
            observe_utilization()
        if method == 'POST' and path == '/v3/create':
            token = inside_publication.set(True)
            try:
                return await f.application(scope, receive, send)
            finally:
                inside_publication.reset(token)
        if slot_ledger is not None and method == 'POST':
            return await slot_ledger.serve(composition.application, scope, receive, send, f._observation_root,
                batch_receipts=f.admission.get('dau_slot_batch_read_receipts') is True, spool=read_spool,
                ingress=f.admission.get('dau_ingress_ledger') is True)
    if scope['type'] == 'lifespan' and os.environ.get('DAU_BUNDLE_ACTIVE') == '1':
        import anyio.to_thread
        limiter = anyio.to_thread.current_default_thread_limiter()
        limiter.total_tokens = int(os.environ['DAU_THREAD_TOKENS'])
        if os.environ['DAU_WORKER_ROLE'] == 'read':
            # Read workers install all serving/auth hooks at import. Only the
            # publisher runs node startup DDL and background write workers.
            from app.middleware import start_request_logging, stop_request_logging
            from research_api import app as node_app

            probe = None
            if f.admission.get('dau_direct_ingress') is True:
                import asyncio
                from dau_ingress import LoopProbe

                probe = LoopProbe(asyncio.get_running_loop())
            try:
                for event in ('startup', 'shutdown'):
                    message = await receive()
                    if message['type'] != 'lifespan.' + event:
                        raise RuntimeError('unexpected read-worker lifespan event')
                    if event == 'startup':
                        start_request_logging(node_app)
                        if f.admission.get('dau_api_log_writer') is True:
                            from dau_api_log_native import instrument
                            from research_api import current as observer

                            instrument(node_app.state.request_log_writer, slot_ledger.request, observer)
                    else:
                        await stop_request_logging(node_app)
                        if f.admission.get('dau_api_log_writer') is True:
                            (f.ROOT / 'api-log-writer.json').write_text(json.dumps(node_app.state.request_log_writer.snapshot()))
                    await send({'type': 'lifespan.' + event + '.complete'})
            finally:
                if probe is not None:
                    probe.close(f.ROOT / 'ingress-loop-lag.json')
            return
    return await composition.application(scope, receive, send)
