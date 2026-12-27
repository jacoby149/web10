"""Scoped CTE for the explicit, developer-authored DAU tally joins."""
import sqlglot

from app.v3.services.safe_query import UnsafeQueryError
from arm_satellite_sql import literal
from dau_direct_tallies import PAGE_SQL
from dau_sustain_scope_proof import checked_route
from engagement_tally_sql import TABLE


DOCUMENT_SERVICES = frozenset({'posts', 'profile'})
COUNTERS = {'posts': ('reposts',), 'comments': ('comments',),
    'reactions': ('reactions:like:direct', 'reactions:dislike:direct')}
SERVICES = DOCUMENT_SERVICES | COUNTERS.keys()
EMPTY_TALLIES = 'WITH tallies AS (SELECT NULL AS doc_id, NULL AS counter_name, NULL AS value WHERE 0) '


def needed(allowed):
    if not SERVICES <= set(allowed or ()):
        raise UnsafeQueryError('direct tallies require app read grants for every input service')
    return SERVICES


def compile_page(sql, *, reader, allowed, readable, proof, certify, compile_documents):
    """Bind authorized sources; leave the SELECT, joins and page rules intact."""
    if sql != PAGE_SQL or not reader or reader == 'anon':
        raise UnsafeQueryError('only the authenticated direct-tally research query is admitted')
    if set(readable) != needed(allowed) or not certify(reader):
        raise UnsafeQueryError('direct-tally authority is incomplete or stale')
    try:
        entry = proof['routes'][reader]['routes']['main']
        ids = frozenset(entry['posts']['verified_ids'])
        if not 1 <= len(ids) <= 21:
            raise ValueError('expected one certified research page')
        scopes = checked_route(proof, reader, 'main', readable, ids)
    except (KeyError, ValueError) as exc:
        raise UnsafeQueryError('no matching certified tally scope') from exc

    # The normal compiler scopes the document sources. Only the server-owned
    # placeholder CTE is replaced, never the app's joins or aggregate logic.
    compiled = compile_documents(EMPTY_TALLIES + sql, {svc: readable[svc] for svc in DOCUMENT_SERVICES},
        member_key=reader, allowed_services=DOCUMENT_SERVICES)
    tree = sqlglot.parse_one(compiled, read='clickhouse')
    ctes = [cte for cte in tree.args['with_'].expressions if cte.alias == 'tallies']
    if len(ctes) != 1:
        raise UnsafeQueryError('missing tally CTE boundary')
    predicates = [f'(scope_key = {literal(scopes[service])} AND '
        f'counter_name IN ({",".join(map(literal, names))}))' for service, names in COUNTERS.items()]
    lookup = (f'SELECT doc_id, counter_name, value FROM {TABLE} '
        f'WHERE doc_id IN ({",".join(map(literal, sorted(ids)))}) AND (' + ' OR '.join(predicates) + ')')
    ctes[0].set('this', sqlglot.parse_one(lookup, read='clickhouse'))
    return tree.sql(dialect='clickhouse'), ids


def check_result(columns, rows, ids):
    """Do not turn an uncertified page or multiplied join into zero counts."""
    if 'doc_id' not in columns:
        raise UnsafeQueryError('direct-tally response lacks its document identity')
    index = columns.index('doc_id')
    actual = [row[index] for row in rows]
    if len(actual) != len(ids) or set(actual) != ids:
        raise UnsafeQueryError('direct-tally response differs from the certified target domain')
