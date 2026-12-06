"""Read-only extension of the sealed DAU group's serving classification."""
from arm_f_native import batch_members_sql, save, verified_group_counts
from arm_satellite_counts import generation
from costfn_task import digest, read
from dau_sustain_native_audit import native_finish


RECEIPT = 'dau-diverse-900-fanout.json'
BASE = 'fanout-template/build.json'


def group_readers(readers):
    result = {}
    for row in readers:
        for group in row['groups']:
            result.setdefault(group, set()).add(row['reader'])
    if not result:
        raise ValueError('nonempty reader group domain required')
    return result


def prepare(root, session, selection_path):
    before, _ = generation(session)
    base = read(root / BASE)
    if (base['droplet_id'], base['canonical_generation']) != (session.host_id, before):
        raise ValueError('fanout extension must bind the native restored generation')
    binding = dict(host=session.host_id, generation=before, base_sha256=digest(root / BASE),
        selection_sha256=digest(selection_path))
    path = root / RECEIPT
    if path.exists():
        prior = read(path)
        if prior['binding'] != binding:
            raise ValueError('retained fanout extension changed inputs')
        return prior
    expected = group_readers(read(selection_path)['readers'])
    groups = sorted(expected)
    counts, native = {}, []
    print(f'[dau-900-fanout] validating exact membership for {len(groups)} selected groups', flush=True)
    for offset in range(0, len(groups), 32):
        batch = groups[offset:offset + 32]
        # Session.rows appends FORMAT JSON itself.
        sql = batch_members_sql(batch).removesuffix(' FORMAT JSON')
        rows, query_id = session.rows(f'dau_900_fanout_members_{offset}', sql, setup_seconds=600)
        counts.update(verified_group_counts(batch, expected, rows))
        native.append(native_finish(session, query_id))
    if (set(counts) != set(expected) or any(base['group_members'][g] != counts[g]
            for g in set(counts) & set(base['group_members'])) or generation(session)[0] != before):
        raise ValueError('extended classification diverged from the sealed native generation')
    result = dict(binding=binding, group_members=counts, native=native)
    save(path, result)
    print(f'[dau-900-fanout] certified {len(counts)} groups; no fanout pointer writes', flush=True)
    return result


def overlay(root, approval, bundle):
    path = root / RECEIPT
    if digest(path) != approval.get('dau_fanout_extension'):
        raise ValueError('serving requires the admitted extended fanout receipt')
    value = read(path)
    base_path = root / BASE
    base = read(base_path)
    counts, binding = value['group_members'], value['binding']
    required = {group for route in bundle['scope_proof']['routes'].values() for group in route['groups']}
    if (not required or set(counts) != required
            or any(type(n) is not int or n <= 0 for n in counts.values())
            or any(counts[g] != base['group_members'][g] for g in required & set(base['group_members']))
            or (binding['host'], binding['generation'], binding['base_sha256']) != (
                approval['droplet_id'], bundle['scope_proof']['binding']['canonical_generation'], digest(base_path))):
        raise ValueError('fanout classification does not cover the exact certified reader domain')
    return dict(base, group_members={**base['group_members'], **counts},
        dau_fanout_extension=approval['dau_fanout_extension'])
