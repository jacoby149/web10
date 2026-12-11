import unittest

import sqlglot

from app.v3.services.safe_query import UnsafeQueryError, build_safe_query
from dau_direct_tallies import PAGE_SQL
from dau_direct_tally_engine import COUNTERS, SERVICES, check_result, compile_page
from engagement_tally_sql import scope


class DirectTallyEngine(unittest.TestCase):
    def setUp(self):
        reader = 'reader'
        groups = {service: ['group'] for service in SERVICES}
        routes = {service: dict(key=scope(reader, service, groups[service], 'generation', 'copy'),
            groups=groups[service], verified_ids=['post']) for service in COUNTERS}
        proof = dict(binding=dict(canonical_generation='generation', copy_hash='copy'),
            routes={reader: dict(readable_by_kind={'main': groups}, routes={'main': routes})})
        self.inputs = dict(reader=reader, allowed=SERVICES, readable=groups, proof=proof,
            certify=lambda _: True, compile_documents=build_safe_query)

    def test_only_the_source_ctes_change_the_authored_query(self):
        sql, ids = compile_page(PAGE_SQL, **self.inputs)
        tree = sqlglot.parse_one(sql, read='clickhouse')
        ctes = {cte.alias: cte.this for cte in tree.args['with_'].expressions}
        self.assertEqual(set(ctes), {'posts', 'profile', 'tallies'})
        self.assertEqual(ctes['tallies'].named_selects, ['doc_id', 'counter_name', 'value'])
        self.assertEqual(ids, {'post'})
        tree.set('with_', None)
        self.assertEqual(tree, sqlglot.parse_one(PAGE_SQL, read='clickhouse'))

    def test_missing_or_stale_authority_does_not_compile(self):
        for overrides in ({'allowed': SERVICES - {'reactions'}}, {'certify': lambda _: False}, {'reader': 'other'}):
            with self.subTest(overrides=overrides), self.assertRaises(UnsafeQueryError):
                compile_page(PAGE_SQL, **{**self.inputs, **overrides})

    def test_response_must_match_certified_page_without_multiplication(self):
        check_result(['doc_id'], [('post',)], {'post'})
        for rows in ([('other',)], [('post',), ('post',)], []):
            with self.subTest(rows=rows), self.assertRaises(UnsafeQueryError):
                check_result(['doc_id'], rows, {'post'})


if __name__ == '__main__':
    unittest.main()
