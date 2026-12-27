"""Compare the existing Python uniform-copy rewrite to a small Rust port."""
import argparse
import ast
import gc
import json
from pathlib import Path
import statistics
import subprocess
import sys
import time

import sqlglot
from sqlglot import exp

HERE = Path(__file__).resolve().parent
COSTFN = HERE.parent
sys.path[:0] = [str(COSTFN), str(COSTFN.parents[2] / 'api')]


def load_fixture(member='reader', groups=('allowed',)):
    from app.v3.services.safe_query import build_safe_query
    import arm_f
    import core_feed
    import engagement_queries

    source = core_feed.wire()['requests'][0]['payload']['sql']
    source = engagement_queries.migrate_sql(arm_f.document_contract(source))
    services = frozenset(('posts', 'profile', 'comments', 'reactions'))
    return build_safe_query(source, {name: list(groups) for name in services}, member_key=member,
        allowed_services=services)


def python_rewrite():
    # Use the exact measured Python function without importing its server setup.
    path = COSTFN / 'engagement_api.py'
    tree = ast.parse(path.read_text(), filename=str(path))
    function, = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == 'uniform_sql']
    namespace = dict(sqlglot=sqlglot, exp=exp, table='engagement_documents')
    exec(compile(ast.Module(body=[function], type_ignores=[]), str(path), 'exec'), namespace)
    return namespace['uniform_sql']


def normalized(sql):
    tree = sqlglot.parse_one(sql, read='clickhouse')
    # Value-preserving parentheses around expressions can differ on re-render.
    for paren in list(tree.find_all(exp.Paren)):
        paren.replace(paren.this)
    return tree


def python_tally():
    from engagement_tally_queries import main

    pointers = [dict(author_key=author, doc_id=f'post-{tag}', group_id='allowed')
        for author, tag in (('alice', 'a'), ('bob', 'b'))]
    profiles = [('alice', 'profile-a'), ('bob', 'profile-b')]
    scopes = dict(reactions='a' * 64, comments='b' * 64, posts='c' * 64)
    return lambda sql: main(sql, pointers, profiles, 'a' * 64, scopes, uniform=True, table='engagement_documents')


def probe(binary, rounds, batches, stage):
    if rounds < 1 or batches < 1:
        raise ValueError('rounds and batches must be positive')
    sql = load_fixture()
    original = python_tally() if stage == 'tally' else python_rewrite()
    expected = original(sql)
    actual = subprocess.check_output([binary, stage], input=sql, text=True)
    if normalized(expected) != normalized(actual):
        differences = sqlglot.diff(normalized(expected), normalized(actual), delta_only=True)
        raise ValueError(f'Rust output does not match the Python output AST: {differences[:12]}')
    if stage == 'tally':
        marker = 'GROUP BY ref_value'
        assert marker in sql
        changed = sql.replace(marker, "AND ref_value <> 'excluded' " + marker, 1)
        refused = subprocess.run([binary, stage], input=changed, text=True, capture_output=True, check=False)
        if not refused.returncode or refused.stdout or 'unexpected tally input' not in refused.stderr:
            raise ValueError('the narrow Rust tally must refuse an additional aggregate filter')
    expected_tables = [node.name for node in normalized(expected).find_all(exp.Table)]
    assert expected_tables.count('engagement_documents') > 0 and 'documents' not in expected_tables

    def rust_ns():
        return int(subprocess.check_output([binary, stage, str(rounds)], input=sql, text=True)) / rounds

    def python_ns():
        for _ in range(10):
            original(sql)
        start = time.perf_counter_ns()
        for _ in range(rounds):
            original(sql)
        return (time.perf_counter_ns() - start) / rounds

    py, rs = [], []
    for batch in range(batches):
        gc.collect()
        if batch % 2:
            rs.append(rust_ns())
            py.append(python_ns())
        else:
            py.append(python_ns())
            rs.append(rust_ns())
    return dict(stage=stage, ast_parity='PASS', changed_tally_filter='REFUSED' if stage == 'tally' else None,
        input_bytes=len(sql.encode()),
        output_bytes=len(expected.encode()), engagement_document_references=expected_tables.count('engagement_documents'),
        rounds_per_batch=rounds, batches=batches, python_ms=statistics.median(py) / 1e6, rust_ms=statistics.median(rs) / 1e6,
        python_batch_ms_per_call=[x / 1e6 for x in py], rust_batch_ms_per_call=[x / 1e6 for x in rs],
        speedup=statistics.median(py) / statistics.median(rs))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('binary', type=Path)
    parser.add_argument('--rounds', type=int, default=150)
    parser.add_argument('--batches', type=int, default=7)
    parser.add_argument('--stage', choices=('uniform', 'tally'), default='uniform')
    args = parser.parse_args()
    print(json.dumps(probe(args.binary.resolve(), args.rounds, args.batches, args.stage), indent=2))
