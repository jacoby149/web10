"""No-engine controls for bounded unions and unchanged candidate-stream semantics."""
import unittest
from unittest.mock import patch

import sqlglot
from sqlglot import exp

from arm_f import key, merge_page
import dau_candidate_batch as batch


def row(group, doc, timestamp, author='author'):
    return {'group_id': group, 'doc_id': doc, 'created_ms': timestamp, 'author_key': author}


def render(group, after, limit):
    if after is not None:
        raise AssertionError('initial batch should have no cursor')
    return f"SELECT '{group}' AS group_id,'a' AS author_key,'p' AS doc_id,3 AS created_ms LIMIT {limit}"


class CandidateBatchTests(unittest.TestCase):
    def test_22_initial_seeks_become_one_statement_with_all_limits(self):
        groups = [f'g{i}' for i in range(22)]
        calls = []

        def read(sql):
            calls.append(sql)
            return [row(group, 'same', 3) for group in groups]

        found, receipts = batch.initial(read, render, groups, 43)
        self.assertEqual(len(calls), 1)
        self.assertEqual(receipts[0]['groups'], 22)
        self.assertEqual(list(found), groups)
        tree = sqlglot.parse_one(calls[0], read='clickhouse')
        self.assertTrue(tree.sql(dialect='clickhouse').startswith(batch.MARKER))
        self.assertEqual([node.expression.this for node in tree.find_all(exp.Limit)], ['43'] * 22)
        self.assertEqual(len(list(tree.find_all(exp.Union))), 21)
        self.assertTrue(all(node.args['distinct'] is False for node in tree.find_all(exp.Union)))

    def test_preserves_duplicate_routes_equal_timestamps_and_refills(self):
        sources = {
            'a': [row('a', 'denied', 9), row('a', 'same', 8), row('a', 'x', 7), row('a', 'y', 6), row('a', 'z', 5)],
            'b': [row('b', 'same', 8), row('b', 'same', 7, 'another')],
            '__small__': [], 'empty': [],
        }
        serial = []

        def fetch(group, after, limit):
            serial.append((group, after is not None))
            return [r for r in sources[group] if after is None or key(r) > key(after)][:limit]

        def resolve(rows):
            return [r for r in rows if r['doc_id'] == 'z' or (r['group_id'] == 'b' and r['doc_id'] == 'same')]

        old = merge_page(list(sources), 3, fetch, resolve, window=3)
        serial.clear()
        new = merge_page(list(sources), 3, fetch, resolve, window=3,
            initial_fetch=lambda n: {g: rows[:n] for g, rows in sources.items() if g != '__small__'})
        self.assertEqual(new, old)
        self.assertEqual([(r['group_id'], r['author_key'], r['doc_id']) for r in new],
            [('b', 'author', 'same'), ('b', 'another', 'same'), ('a', 'author', 'z')])
        self.assertIn(('a', True), serial)
        self.assertNotIn(('empty', False), serial)
        self.assertIn(('__small__', False), serial)

    def test_separates_chunks_and_rejects_out_of_scope_or_over_cap_rows(self):
        with patch.object(batch, 'MAX_BRANCHES', 2):
            found, receipts = batch.initial(lambda _: [], render, ['a', 'b', 'c'], 2)
        self.assertEqual([r['groups'] for r in receipts], [2, 1])
        self.assertEqual(found, {'a': [], 'b': [], 'c': []})
        for wrong in ([row('unknown', 'x', 1)], [row('a', 'x', 2), row('a', 'y', 1)]):
            with self.assertRaises(ValueError):
                batch.initial(lambda _: wrong, render, ['a'], 1)
        with patch.object(batch, 'MAX_SQL_BYTES', 225):
            self.assertEqual([len(groups) for groups, _ in batch.statements((g, 's'*55) for g in ('a', 'b'))], [1, 1])
            with self.assertRaises(ValueError):
                list(batch.statements([('a', 'x'*225)]))


if __name__ == '__main__':
    unittest.main()
