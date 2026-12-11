"""Behavior tests; set DAU_TEST_VALKEY_SOCKET for a disposable native service."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from dau_valkey_cache import ValkeyCache


class CacheTests(unittest.TestCase):
    def test_unavailable_cache_does_not_supply_authority_or_fail_the_build(self):
        with TemporaryDirectory() as tmp:
            cache = ValkeyCache(str(Path(tmp) / 'absent.sock'))
            self.assertIsNone(cache.observe_version('generation'))
            events = []
            self.assertEqual(cache.obtain('form', 1, 'generation', (), lambda: 'compiled',
                lambda *event: events.append(event)), 'compiled')
            self.assertEqual(events, [('form', 'read_busy'), ('form', 'miss')])

    @unittest.skipUnless(os.environ.get('DAU_TEST_VALKEY_SOCKET'), 'requires an empty disposable Valkey')
    def test_two_workers_reuse_exact_bytes_and_do_not_cross_generations(self):
        path = os.environ['DAU_TEST_VALKEY_SOCKET']
        first, second = ValkeyCache(path), ValkeyCache(path)
        self.addCleanup(first.client.close)
        self.addCleanup(second.client.close)
        self.assertEqual(first.client.command('DBSIZE'), 0)
        self.addCleanup(first.client.command, 'FLUSHDB', 'SYNC')
        self.assertEqual(first.observe_version('one'), 1)
        self.assertEqual(second.observe_version('one'), 1)
        events = []
        def count(*event):
            events.append(event)
        def obtain(cache, epoch, fingerprint, value):
            return cache.obtain('form', epoch, fingerprint, ('exact',), value, count)
        self.assertEqual(first.state()['entries'], 0)
        self.assertEqual(obtain(first, 1, 'one', lambda: {'query': 'first'}), {'query': 'first'})
        self.assertEqual(obtain(second, 1, 'one', self.fail), {'query': 'first'})
        self.assertEqual(second.observe_version('two'), 2)
        self.assertEqual(obtain(second, 2, 'two', lambda: {'query': 'second'}), {'query': 'second'})
        self.assertEqual(first.observe_version('one'), 3)
        self.assertEqual(events, [('form', 'miss'), ('form', 'hit'), ('form', 'miss')])


if __name__ == '__main__':
    unittest.main()
