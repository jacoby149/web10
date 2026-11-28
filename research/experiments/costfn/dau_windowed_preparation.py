"""Push trusted DAU page identities into complete canonical history partitions."""

from functools import lru_cache

import sqlglot
from sqlglot import exp

from arm_satellite_sql import literal as q
from dau_sustain_compiled_cache import memoize_sql


def parse(sql):
    return sqlglot.parse_one(sql, read='clickhouse')


def values(rows):
    return ','.join('(' + ','.join(q(value) for value in row) + ')' for row in sorted(set(rows)))


def predicate(text):
    return parse('SELECT 1 WHERE ' + text).args['where'].this


def bound_history(tree, pairs):
    """Constrain physical scans before ranking; preserve every version of each key."""
    if not pairs or any(len(pair) != 2 or any(not isinstance(x, str) or not x for x in pair) for pair in pairs):
        raise ValueError('nonempty, full trusted document identities required')
    seen = []
    for table in tree.find_all(exp.Table):
        if table.name not in ('documents', 'doc_groups'):
            continue
        owner = table.find_ancestor(exp.Select)
        partition = {'author_key', 'doc_id'} if table.name == 'documents' else {'doc_id', 'group_id'}
        windows = [w for w in owner.find_all(exp.Window) if w.find_ancestor(exp.Select) is owner]
        if (len(windows) != 1 or {col.name for col in windows[0].args['partition_by']} != partition
                or table is not owner.args['from_'].this):
            raise ValueError('unexpected canonical history shape')
        if table.name == 'documents':
            clause = '(author_key,doc_id) IN (' + values(pairs) + ')'
        else:
            clause = 'doc_id IN (' + ','.join(q(doc) for doc in sorted({doc for _, doc in pairs})) + ')'
        owner.where(predicate(clause), copy=False)
        seen.append(table.name)
    if sorted(seen) != ['doc_groups', 'documents']:
        raise ValueError('expected exactly one canonical document and attachment scan')
    return tree


@memoize_sql
def prepare_lookup(compiled, pairs):
    tree = parse(compiled)
    if (not isinstance(tree, exp.Select) or not tree.args.get('distinct') or
            tuple(item.alias_or_name for item in tree.expressions) !=
            ('doc_id', 'author_key', 'posted_by', 'body', 'ad_mode', 'ad_target')):
        raise ValueError('expected original server-owned binder shape')
    bounded = bound_history(tree, pairs)
    return '/* DAU_PREPARE_EXACT_HISTORY */ ' + bounded.sql(dialect='clickhouse')


@lru_cache(maxsize=192)
def query_shape(compiled):
    tree = parse(compiled)
    main = 'profile_body' in {item.alias_or_name for item in tree.expressions} and bool(tree.args.get('joins'))
    if not main or tree.args.get('qualify') is None:
        return main, False, None, None
    return main, True, tree.args['from_'].this.name, int(tree.args['limit'].expression.this)


@lru_cache(maxsize=192)
def page_shape(compiled):
    tree = parse(compiled)
    source = tree.args['from_'].this
    if (not isinstance(source, exp.Table) or source.name != 'posts' or source.alias != 'p'
            or tree.args.get('qualify') is None or tree.args.get('order') is None):
        raise ValueError('bounded authority stage requires the captured chronological feed')
    where = tree.args['where']
    if any(column.table != 'p' for column in where.find_all(exp.Column)):
        raise ValueError('feed predicate has a dependency outside the post boundary')
    return tree


@memoize_sql
def authority_lookup(compiled, triples):
    tree = page_shape(compiled)
    post_boundary, = (cte.this for cte in tree.args['with_'].expressions if cte.alias == 'posts')
    boundary = bound_history(post_boundary.copy(), tuple((author, doc) for author, doc, _ in triples))
    query = parse('SELECT p.author_key,p.doc_id,p.group_id,toUnixTimestamp64Milli(p.created_at) AS created_ms '
                  'FROM (' + boundary.sql(dialect='clickhouse') + ') AS p')
    query.set('where', tree.args['where'].copy())
    for key in ('qualify', 'order'):
        query.set(key, tree.args[key].copy())
    query.where(predicate('(p.author_key,p.doc_id,p.group_id) IN (' + values(triples) + ')'), copy=False)
    return '/* DAU_WINDOW_AUTHORITY */ ' + query.sql(dialect='clickhouse')


def page_proof(read, compiled, pointers):
    triples = tuple(sorted({(p['author_key'], p['doc_id'], p['group_id']) for p in pointers}))
    return read(authority_lookup(compiled, triples))
