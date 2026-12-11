"""No-cloud launch and pacing contract for the two new sizing arms."""
import unittest

import arm_f_cloud as cloud
from dau_serving_bundle import headroom_enabled, worker_layout
from dau_sizing import ARMS, GIB, SECONDS, TASK, for_record, require_preflight_only
from dau_sustain_workload import read_schedule
from engagement_window import SECONDS as BACKSTOP, TASK_RULES


def lease(key):
    shape = ARMS[key]
    start = 1800000000
    return dict(name='web10-fanout-f-123456abcdef', tag='web10-fanout-f-123456abcdef', configuration='F',
        account_uuid='disposable-test-account', region='atl1', size=shape.slug, hourly_usd=shape.hourly,
        created_epoch=start, deadline=start + BACKSTOP, budget_deadline=start + SECONDS, max_usd=25,
        portable_snapshot_id=cloud.PREPARED_DAU, costfn_task_id=TASK, costfn_run_rules=TASK_RULES,
        dau_sizing_arm=key, dau_peak_only=True, dau_reader_scale=True, dau_memory_rebalance=True)


class Sizing(unittest.TestCase):
    def test_named_sizing_admission_is_explicitly_parity_only(self):
        for key in ARMS:
            with self.subTest(key=key):
                record = lease(key)
                with self.assertRaises(ValueError):
                    require_preflight_only(record, True)
                record['dau_sizing_preflight_only'] = True
                self.assertTrue(require_preflight_only(record, True))
                with self.assertRaises(ValueError):
                    require_preflight_only(record, False)
        with self.assertRaises(ValueError):
            require_preflight_only({}, True)

    def test_exact_half_and_full_open_loop_schedule(self):
        template = dict(name='CAL-BURST', rate=15.0, duration_s=60)
        for key, shape in ARMS.items():
            with self.subTest(key=key):
                offers = read_schedule([shape.burst(template)], readers=shape.feeds)
                self.assertEqual(len(offers), shape.feeds)
                self.assertEqual([row['reader_index'] for row in offers], list(range(shape.feeds)))
                self.assertLess(offers[-1]['offset_s'], 60)
                self.assertAlmostEqual(offers[1]['offset_s'], 60 / shape.feeds)

    def test_exact_hardware_envelope_and_reader_layout(self):
        self.assertEqual(ARMS['500k'].provider_spec, (16, 32768, 80, .58828))
        self.assertEqual(ARMS['1m'].provider_spec, (32, 65536, 80, 1.16559))
        for key, shape in ARMS.items():
            with self.subTest(key=key):
                item = lease(key)
                self.assertIs(for_record(item), shape)
                cloud.validate(item)
                app = dict(item, purpose='DAU_SUSTAINED_CONTRACT_RATE', dau_overnight=True,
                    dau_windowed_preparation=True, dau_calibration_utilization=True,
                    dau_portable_64='a' * 64, dau_prepared_snapshot_id=cloud.PREPARED_DAU,
                    dau_serving_profile=shape.profile, dau_envelope=shape.caps)
                selected = headroom_enabled(app)
                workers = worker_layout(selected)
                self.assertEqual(workers[0], (80, 'write', 4))
                self.assertEqual(len(workers), shape.workers + 1)
                self.assertTrue(all(role == 'read' and slots == 8 for _, role, slots in workers[1:]))
                self.assertGreaterEqual(shape.budget(int((shape.ram_gib - 0.7) * GIB))['unassigned_bytes'], 3.75 * GIB)
                with self.assertRaises(ValueError):
                    cloud.validate(dict(item, size='wrong-host'))
        with self.assertRaises(ValueError):
            ARMS['1m'].budget(32 * GIB)
        self.assertLess(sum(shape.hourly for shape in ARMS.values()) * SECONDS / 3600, 25)


if __name__ == '__main__':
    unittest.main()
