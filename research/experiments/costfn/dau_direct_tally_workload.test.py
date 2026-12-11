from copy import deepcopy
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock

from arm_f_http import HTTP
from dau_direct_tallies import DIRECT_PATH, LEGACY_PATH, PAGE_SQL, expected_path


class DirectTallyWorkload(unittest.IsolatedAsyncioTestCase):
    async def test_opt_in_sends_authored_sql_on_the_existing_main_request(self):
        doc = '00000000-0000-0000-0000-000000000001'
        requests = [dict(path='/v3/query', payload=dict(sql='SELECT old')), *[
            dict(path='/v3/query', payload=dict(sql=f'SELECT {n} WHERE doc_id IN (__POST_IDS__)'))
            for n in (1, 2)], dict(path='/v3/contentViews', payload=dict(doc_ids=[]))]
        original = deepcopy(requests)
        for operation, sql, path in [({}, 'SELECT old', LEGACY_PATH),
                ({'dau_direct_tallies': True}, PAGE_SQL, DIRECT_PATH)]:
            with self.subTest(operation=operation):
                post = AsyncMock(side_effect=[({'rows': [{'doc_id': doc}]}, {'request_id': 'main', 'path_mode': path}), *[
                    ({'rows': []}, {'request_id': str(i)}) for i in (1, 2, 3)]])
                http = SimpleNamespace(session=SimpleNamespace(operation=operation), capture=dict(requests=requests),
                    post=post, manifest={'origin': 'https://example.invalid'})
                sample = await HTTP.sequence(http, 'fixture', ['group'])
                self.assertEqual(expected_path(operation), sample['path_mode'])
                self.assertEqual(post.await_args_list[0].args[1]['sql'], sql)
                self.assertEqual(post.await_count, len(requests))
                self.assertEqual(requests, original)


if __name__ == '__main__':
    unittest.main()
