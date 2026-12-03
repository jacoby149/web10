"""No-engine controls for the handler occupancy ledger."""
import asyncio
from pathlib import Path
from tempfile import TemporaryDirectory
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from dau_slot_ledger import defer_receipt, exclusive, held, install, offload_stdout, request, segment, serve


class SlotLedger(unittest.TestCase):
    def test_stdout_moves_to_owned_spool_only_for_timed_reads_and_reconciles(self):
        from dau_read_spool import materialize, stdout_custody

        key = 'a' * 32
        row = dict(request_id=key, status=200)
        original = []
        observe = offload_stdout(original.append)
        observe(row)
        self.assertEqual(original, [row])
        state = dict(request_id=key, phase='CAL-BURST', spool_events=[])
        token = request.set(state)
        try:
            observe(row)
            self.assertEqual(original, [row])
            with self.assertRaises(ValueError):
                observe(dict(row, request_id='b' * 32))
        finally:
            request.reset(token)
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'F-stages').mkdir()
            (root / 'stdout-observations').mkdir()
            materialize(root, root, key, {}, [*state['spool_events'], ('stage', key, {})])
            self.assertEqual(stdout_custody(root, [dict(request_ids=[key])]), 1)
            with self.assertRaises(ValueError):
                stdout_custody(root, [])

    def test_queue_never_enters_occupancy_or_double_counts_the_driver_pool(self):
        slot = dict(queued=0, start=5, end=20, segments=[dict(name='engine_roundtrip', start=3, end=17),
            dict(name='pool_checkout', start=6, end=8), dict(name='cache_access', start=10, end=15)])
        totals = exclusive(slot, 2, 18)
        self.assertEqual(totals['queued'], 3)
        self.assertEqual(totals['occupied'], 13)
        self.assertEqual(totals['pool_checkout'], 2)
        self.assertEqual(totals['engine_roundtrip'], 10)
        self.assertEqual(totals['cache_access'], 0)
        self.assertEqual(totals['unclassified'], 1)

    def test_real_anyio_limiter_acquires_before_worker_and_releases_after(self):
        import anyio.to_thread as threads

        async def exercise():
            install()
            state = {'slots': []}
            token = request.set(state)
            limiter = threads.current_default_thread_limiter()

            def work():
                if held.get() is None:
                    raise AssertionError('worker did not inherit its actual slot')
                with segment('engine_roundtrip', result_id=lambda: 'observed-native-id'):
                    return 42

            try:
                self.assertEqual(await threads.run_sync(work), 42)
            finally:
                request.reset(token)
            self.assertEqual(limiter.borrowed_tokens, 0)
            self.assertEqual(len(state['slots']), 1)
            slot = state['slots'][0]
            self.assertLessEqual(slot['queued'], slot['start'])
            self.assertLessEqual(slot['start'], slot['segments'][0]['start'])
            self.assertLessEqual(slot['segments'][0]['end'], slot['end'])
            self.assertEqual(slot['segments'][0]['query_id'], 'observed-native-id')
        asyncio.run(exercise())

    def test_batches_read_receipts_once_before_responding_in_request_order(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            identity = 'a' * 32
            file = root / (identity + '.jsonl')
            events = []

            async def app(_scope, _receive, send):
                self.assertFalse(defer_receipt(root / 'other.jsonl', {}))
                self.assertTrue(defer_receipt(file, {'query_id': 'one'}))
                self.assertTrue(defer_receipt(file, {'query_id': 'two'}))
                await send({'type': 'http.response.start'})
                await send({'type': 'http.response.body'})

            async def send(message):
                events.append(message['type'])

            mock_observe = SimpleNamespace(append_many=lambda p, rows: events.append((p, [r['query_id'] for r in rows])))
            scope = {'path': '/v3/query', 'headers': [(b'x-research-id', identity.encode())]}
            with patch.dict('sys.modules', arm_f_observe=mock_observe):
                asyncio.run(serve(app, scope, None, send, root, batch_receipts=True))
            self.assertEqual(events, [(file, ['one', 'two']), 'http.response.start', 'http.response.body'])
            self.assertNotIn('read_receipts', (root / 'slot-ledger.jsonl').read_text())

    def test_nonblocking_spool_can_lag_and_rejects_overflow_without_synchronous_writes(self):
        from dau_read_spool import Spool

        with TemporaryDirectory() as temp:
            root = Path(temp)
            spool = Spool(root, root, max_jobs=1, max_bytes=64)
            spool.offer({'request_id': 'one'}, [], 40)
            spool.offer({'request_id': 'over-limit'}, [], 40)
            self.assertEqual((spool.accepted, spool.lost, spool.written), (1, 1, 0))
            self.assertFalse((root / 'read-spool.jsonl').exists())
            (root / 'read-spool-release').touch()
            for _ in range(100):
                if (root / 'read-spool-status.json').exists():
                    break
                time.sleep(0.01)
            self.assertEqual(spool.written, 1)
            self.assertIn('one', (root / 'read-spool.jsonl').read_text())


if __name__ == '__main__':
    unittest.main()
