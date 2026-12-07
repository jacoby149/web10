"""Batch independent, already-bounded DAU candidate seeks; never grant access."""

MARKER = '/* DAU_INITIAL_CANDIDATE_BATCH */ '
MAX_BRANCHES = 32
MAX_SQL_BYTES = 192 * 1024


def statements(branches):
    pending, size = [], 0
    prefix = MARKER + 'SELECT group_id,author_key,doc_id,created_ms FROM ('
    suffix = ') ORDER BY group_id,created_ms DESC,doc_id DESC,author_key DESC'
    wrapper = len(prefix) + len(suffix)
    for group, sql in branches:
        atom = len(sql.encode()) + 2
        if wrapper + atom > MAX_SQL_BYTES:
            raise ValueError('single candidate seek exceeds the DAU batch statement bound')
        if pending and (len(pending) >= MAX_BRANCHES or wrapper + size + 11 + atom > MAX_SQL_BYTES):
            yield [g for g, _ in pending], prefix + ' UNION ALL '.join('(' + s + ')' for _, s in pending) + suffix
            pending, size = [], 0
        size += atom + (11 if pending else 0)
        pending.append((group, sql))
    if pending:
        yield [g for g, _ in pending], prefix + ' UNION ALL '.join('(' + s + ')' for _, s in pending) + suffix


def initial(read, render, groups, limit):
    """Partition returned pointers by their real group; keep the existing per-group cap."""
    if type(limit) is not int or limit <= 0 or len(groups) != len(set(groups)) or '__small__' in groups:
        raise ValueError('invalid candidate batch scope')
    result = {group: [] for group in groups}
    batches = []
    for batch, sql in statements((group, render(group, None, limit)) for group in groups):
        allowed = set(batch)
        rows = read(sql)
        for row in rows:
            group = row['group_id']
            if group not in allowed:
                raise ValueError('candidate batch returned a group outside its input')
            result[group].append(row)
            if len(result[group]) > limit:
                raise ValueError('candidate batch exceeded its per-group cap')
        batches.append(dict(groups=len(batch), limit_per_group=limit, rows=len(rows), sql_bytes=len(sql.encode())))
    return result, batches
