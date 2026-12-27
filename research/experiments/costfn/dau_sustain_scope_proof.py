"""Native indexed-scope preparation, with every reader tied to its oracle."""

import hashlib
import json
import sqlglot
from sqlglot import exp

from arm_f_native import save
from arm_satellite_batch import final_sql
from arm_satellite_counts import generation
from arm_satellite_sql import literal as q
from costfn_task import ParityDivergence, digest, read
import dau_sustain_workload as wl
import dau_sustain_scope_transport as transport
import engagement_composition as composition
import engagement_composition_setup as composition_setup
import engagement_pairs as pairs
from engagement_ref import bounded_boundary, targets
import engagement_tally_build as tally
import engagement_tally_sql as sql
from dau_sustain_native_audit import native_finish, native_finishes


ROUTES = {'main': ('posts', 'comments', 'reactions'), 'reactions': ('reactions',), 'comments': ('comments',)}
REFERENCE_IDS = 'dau_oracle_targets'
RAW_KEYS = 'dau_oracle_ref_keys'


def tally_parts(session):
    parts, query = session.rows('dau_tally_current_parts', "SELECT name,toString(rows) AS rows,"
        "toString(data_version) AS data_version FROM system.parts WHERE database='web10' AND table='"
        + sql.TABLE + "' AND active ORDER BY name")
    if not parts:
        raise ValueError('indexed reader scope table has no active parts')
    return hashlib.sha256(json.dumps(parts, sort_keys=True).encode()).hexdigest(), query


def expected_scopes(profile):
    by_kind = profile['actual_readable_by_kind']
    for label, services in ROUTES.items():
        for service in services:
            yield label, service, by_kind[label][service]


def checked_route(proof, reader, label, readable, ids):
    """Select exact frozen tally keys only after the caller's live query gate."""
    entry = proof['routes'].get(reader)
    if not entry or label not in ROUTES:
        raise ValueError('unbuilt indexed reader route')
    expected = entry['readable_by_kind'][label]
    if {service: sorted(groups) for service, groups in expected.items()} != {
            service: sorted(groups) for service, groups in readable.items()}:
        raise ValueError('live reader scope does not match indexed certificate')
    handles = entry['routes'][label]
    if set(handles) != set(ROUTES[label]):
        raise ValueError('certified indexed route omitted a service')
    result = {}
    for service, record in handles.items():
        actual_key = sql.scope(reader, service, expected[service],
            proof['binding']['canonical_generation'], proof['binding']['copy_hash'])
        if (actual_key != record['key'] or sorted(record['groups']) != sorted(expected[service])
                or not ids or not set(ids) <= set(record['verified_ids'])):
            raise ValueError('indexed route keys or complete-page coverage differ from certificate')
        result[service] = actual_key
    return result


def exact_page_insert(reader, service, groups, key, ids):
    """Bound only candidate identities and emitted counters, not policy/history."""
    requested = targets(ids)
    fine = {'comments': 'parent_id', 'reactions': 'target_id'}.get(service)
    predicate = 'ref_value IN (' + requested + ')'
    if fine:
        predicate += ' OR JSONExtractString(body,' + q(fine) + ') IN (' + requested + ')'
    original = sql.boundary(service, groups, reader, table='documents')
    historical_keys = pairs.seek(ids)  # Both root and fine edges; over-selection is safe.
    bounded = bounded_boundary(original, historical_keys, predicate, table='engagement_documents')
    return sql.insert(bounded, service, key, 0, 1) + ' HAVING doc_id IN (' + requested + ')'


def build_page_scope(writer, record, reader, service, groups, source_generation, copy_hash, ids):
    key = sql.scope(reader, service, groups, source_generation, copy_hash)
    prior = record['scopes'].get(key)
    if prior:
        if prior.get('verified_ids') not in (None, ids):
            raise ValueError('cannot reuse a page tally for another target set')
        return key
    query = exact_page_insert(reader, service, groups, key, ids)
    partial_label = 'dau_page_tally_' + key[:16]
    final_label = 'dau_page_tally_finalize_' + key[:16]
    _, partial = writer.query(partial_label, query)
    _, final = writer.query(final_label, final_sql(key, sql.PARTS, sql.TABLE))
    record['scopes'][key] = dict(verified_ids=ids, partial=stored_write_finish(writer, partial_label, partial),
        consolidation=stored_write_finish(writer, final_label, final))
    return key


def stored_write_finish(writer, label, identity):
    value = read(writer.book.folder / (label + '.json'))
    native = value['native']
    if (value['outcome'], value['query_id'], native['query_id'], native['type'], int(native['exception_code'])) != (
            'PASS', identity, identity, 'QueryFinish', 0):
        raise ValueError('page tally write does not match its exact durable native receipt')
    return native


def independent_key_source(reference_ids=REFERENCE_IDS, raw_keys=RAW_KEYS):
    """Scan raw canonical versions once; do not consult pairs or tally state."""
    return (f'INSERT INTO {raw_keys} SELECT DISTINCT collection_name, target,author_key,doc_id FROM ('
        "SELECT collection_name,author_key,doc_id,arrayJoin(arrayDistinct([ref_value,multiIf("
        "collection_name='reactions',JSONExtractString(body,'target_id'),"
        "collection_name='comments',JSONExtractString(body,'parent_id'),'')])) AS target "
        "FROM engagement_documents WHERE collection_name IN ('posts','comments','reactions')) "
        f'WHERE target IN (SELECT doc_id FROM {reference_ids})')


def prepare_independent_keys(writer, ids, *, namespace='dau_oracle'):
    if not ids or len(ids) != len(set(ids)):
        raise ValueError('distinct complete independent oracle target domain required')
    reference_ids, raw_keys = namespace + '_targets', namespace + '_ref_keys'
    writer.query(namespace + '_targets_ddl', f'CREATE TABLE {reference_ids} (doc_id String) ENGINE=MergeTree ORDER BY doc_id')
    for offset in range(0, len(ids), 128):
        raw = ','.join('(' + q(doc) + ')' for doc in ids[offset:offset + 128])
        writer.query(f'{namespace}_targets_{offset}', f'INSERT INTO {reference_ids} VALUES ' + raw)
    rows, ident = writer.rows(namespace + '_target_check', f'SELECT doc_id FROM {reference_ids} ORDER BY doc_id')
    if [row['doc_id'] for row in rows] != ids:
        raise ValueError('independent key scan does not cover the exact oracle target domain')
    writer.query(namespace + '_keys_ddl', f'CREATE TABLE {raw_keys} (service String, target String, author_key String,doc_id String) '
        'ENGINE=MergeTree ORDER BY (service,target,author_key,doc_id)')
    _, complete = writer.query(namespace + '_keys_scan', independent_key_source(reference_ids, raw_keys))
    return dict(targets=len(ids), target_census=native_finish(writer, ident), canonical_scan=native_finish(writer, complete))


def bounded_independent_oracle(service, groups, reader, ids, *, raw_keys=RAW_KEYS):
    """Restrict only complete history partitions of the independent raw oracle."""
    statement = sql.oracle(service, groups, reader, ids)
    tree = sqlglot.parse_one(statement, read='clickhouse')
    destination = f'SELECT author_key,doc_id FROM {raw_keys} WHERE service=' + q(service) + ' AND target IN (' + targets(ids) + ')'
    seen = set()
    for table in list(tree.find_all(exp.Table)):
        if table.name == 'engagement_documents':
            predicate = '(author_key,doc_id) IN (' + destination + ')'
        elif table.name == 'doc_groups':
            predicate = 'doc_id IN (SELECT doc_id FROM (' + destination + '))'
        else:
            continue
        seen.add(table.name)
        table.find_ancestor(exp.Select).where(sqlglot.parse_one('SELECT 1 WHERE ' + predicate,
            read='clickhouse').args['where'].this, copy=False)
    if seen != {'engagement_documents', 'doc_groups'}:
        raise ValueError('raw tally oracle lost document or attachment history')
    return tree.sql(dialect='clickhouse')


def prepare(root, session, oracle_index, *, directory='dau-scopes', source_directory='dau-reader-oracles',
            prior_proof_directory=None, task_setup='task-setup/dau-scopes'):
    """Extend the already-certified tally table on the quiescent working copy.

    Readers already certified in the banked ledger or a sealed prior proof
    reuse their scope keys; only the population's new scopes are written and
    independently checked.
    """
    source = root / source_directory
    entries = oracle_index['readers']
    population = len(entries)
    if population != oracle_index.get('population', wl.READERS) or len({entry['reader'] for entry in entries}) != population:
        raise ValueError('every distinct frozen reader needs an independent oracle')
    banked = read(root / 'tallies/build.json')
    copy_hash = read(root / 'copy-proof.json')['parts_sha256']
    source_generation, _ = generation(session)
    if (not banked['verified'] or banked['copy_parts_sha256'] != copy_hash
            or banked['canonical_generation'] != source_generation):
        raise ValueError('reader preparation requires certified current indexed furniture')
    composed = read(root / 'composition-proof.json')
    composition.gate('refs', composed['gates']['refs'])
    if (composed['copy_parts_sha256'] != copy_hash
            or composed['immutable_parts'][pairs.TABLE] != composition_setup.parts(session, pairs.TABLE)[0]):
        raise ValueError('bounded tally candidates require the certified immutable full-history pairs index')
    proof_directory = root / directory
    proof_directory.mkdir(mode=0o700, exist_ok=True)
    index_file = source / 'oracle-index.json'
    packet_binding = dict(oracle_index_sha256=digest(index_file), canonical_generation=source_generation,
        copy_hash=copy_hash)
    proof = proof_directory / 'proof.json'
    if proof.exists():
        value = read(proof)
        if value['binding'] != packet_binding or value['parts_sha256'] != tally_parts(session)[0]:
            raise ValueError('retained reader certificate no longer matches its index and physical parts')
        return value
    prior_file, prior_scopes = None, {}
    if prior_proof_directory:
        prior_file = root / prior_proof_directory / 'proof.json'
        prior = read(prior_file)
        if (prior['binding']['oracle_index_sha256'] != digest(root / 'dau-reader-oracles/oracle-index.json')
                or prior['binding']['canonical_generation'] != source_generation
                or prior['binding']['copy_hash'] != copy_hash
                or prior['parts_sha256'] != tally_parts(session)[0]):
            raise ValueError('prior reader proof does not bind the sealed index and certified tally parts')
        for profile in prior['routes'].values():
            for handles in profile['routes'].values():
                for item in handles.values():
                    prior_scopes[item['key']] = dict(verified_ids=item['verified_ids'])
    from costfn_seed_resume import setup_writes
    writer = setup_writes(session, root / task_setup, 'engagement_documents', 'doc_groups')
    packets, all_ids = {}, set()
    for entry in entries:
        path = source / f"reader-{entry['index']:03d}" / 'oracle.json'
        if digest(path) != entry['sha256']:
            raise ValueError('reader oracle packet hash mismatch')
        packet = read(path)
        profile = packet['profile']
        reader = entry['reader']
        if (profile['reader'], profile['index']) != (reader, entry['index']):
            raise ValueError('reader preparation cannot reuse a different reader oracle')
        ids = sorted(set(packet['ids']) | {row['doc_id'] for row in packet['rows']})
        if not ids:
            raise ValueError('non-empty frozen Following page required')
        packets[reader] = profile, ids
        all_ids.update(ids)
    # Initialize the durable write book with the original transport, including
    # its saved exact canonical part types, then use one private connection for
    # the untimed page-scope work. Previously recorded native IDs stay valid.
    with transport.connect(session) as direct:
        writer.session = direct
        writer.book.session = direct
        return prepare_routes(proof, packet_binding, session, direct, writer, banked, packets,
            sorted(all_ids), source_generation, copy_hash,
            prior=dict(sha256=digest(prior_file), reused_scopes=len(prior_scopes)) if prior_file else None,
            prior_scopes=prior_scopes)


def prepare_routes(proof, packet_binding, original, session, writer, banked, packets, all_ids, source_generation, copy_hash,
                   *, prior=None, prior_scopes=None):
    namespace = 'dau_900_oracle' if prior else 'dau_oracle'
    independent = prepare_independent_keys(writer, all_ids, namespace=namespace)
    seed = {**dict(banked['scopes']), **(prior_scopes or {})}
    record_file = proof.parent / 'scope-ledger.json'
    if record_file.exists():
        stored = read(record_file)
        if stored['binding'] != packet_binding or any(stored['scopes'].get(key) != value for key, value in seed.items()):
            raise ValueError('retained scope ledger no longer matches its certified seed')
        record = dict(scopes=stored['scopes'])
    else:
        record = dict(scopes=seed)
    routes, verified = {}, {}
    for reader, (profile, ids) in packets.items():
        route = routes[reader] = dict(index=profile['index'], groups=profile['groups'],
            readable_by_kind=profile['actual_readable_by_kind'], routes={})
        for label, service, groups in expected_scopes(profile):
            key = build_page_scope(writer, record, reader, service, groups, source_generation, copy_hash, ids)
            if key in verified:
                item = verified[key]
                if item['verified_ids'] != ids or sorted(item['groups']) != sorted(groups):
                    raise ValueError('native reader verification cannot cross a scope or page domain')
                route['routes'].setdefault(label, {})[service] = item
                continue
            found, native_id = session.rows('dau_exact_independent_' + key[:12],
                bounded_independent_oracle(service, groups, reader, ids, raw_keys=namespace + '_ref_keys'))
            expected = {(row['doc_id'], row['counter_name']): int(row['value']) for row in found}
            observed, stored_id = tally.stored(session, key, ids)
            if len(found) != len(expected) or observed != expected:
                raise ParityDivergence('indexed scope differs from independent canonical tally')
            receipts = native_finishes(session, [native_id, stored_id])
            item = dict(key=key, groups=groups, verified_ids=ids, native=receipts[native_id],
                stored_native=receipts[stored_id])
            verified[key] = item
            route['routes'].setdefault(label, {})[service] = item
            # Durable checkpoint: a resumed preparation must never re-insert a
            # scope the stopped attempt already verified natively.
            save(record_file, dict(binding=packet_binding, scopes=record['scopes']))
    writer.query('dau_tally_settle', 'OPTIMIZE TABLE ' + sql.TABLE + ' FINAL')
    parts_hash, query_id = tally_parts(session)
    if generation(original)[0] != source_generation:
        raise ValueError('canonical source changed while building reader furniture')
    value = dict(binding=packet_binding, routes=routes, parts_sha256=parts_hash,
        independent_key_source=independent, parts_native=native_finish(session, query_id),
        **(dict(prior_proof=prior) if prior else {}))
    save(proof, value)
    return value
