"""No-engine controls for the handler occupancy ledger."""
import asyncio
import unittest

from dau_slot_ledger import exclusive, held, install, request, segment


class SlotLedger(unittest.TestCase):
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


if __name__ == '__main__':
    unittest.main()
