from copy import deepcopy
import unittest

from dau_logging_ab import OFFERED, REQUIRED_GATES, compare


def fixture(arm):
    rows = [dict(phase=phase, slot=i, offered_s=i * end / count, finished_s=i * end / count + 2,
        error_class=None) for phase, (count, end) in OFFERED.items() for i in range(count)]
    return dict(arm=arm, binding=dict(host=1, source_sha256='source', sealed_export_sha256='store',
        workload_sha256='workload', serving='8x16'), gates=dict.fromkeys(REQUIRED_GATES, True),
        timed_metadata_logs=dict(accepted=4992, written=4992, pending=0, dropped=0, failed=0), reads=rows)


class LoggingAB(unittest.TestCase):
    def test_uses_common_cutoff_not_arm_drain_bound(self):
        control, treatment = fixture('inline'), fixture('writer')
        control['configured_drain_s'] = 60
        treatment['configured_drain_s'] = 1
        treatment['reads'][-1]['finished_s'] = 64
        result = compare(control, treatment)
        self.assertEqual(result['control']['CAL-BURST']['outstanding']['3'], 0)
        self.assertEqual(result['treatment']['CAL-BURST']['outstanding']['3'], 1)
        self.assertFalse(result['peak_drain_at_common_3s'])

    def test_cannot_trade_integrity_or_comparability_for_throughput(self):
        for key, field, value in (
            ('gates', 'exact_native_log_inserts', False),
            ('timed_metadata_logs', 'dropped', 1),
            ('binding', 'host', 2),
        ):
            control, treatment = fixture('inline'), fixture('writer')
            treatment[key][field] = value
            with self.subTest(field=field), self.assertRaises(ValueError):
                compare(control, treatment)
        control, treatment = fixture('inline'), fixture('writer')
        treatment['reads'][-1] = deepcopy(treatment['reads'][-2])
        with self.assertRaisesRegex(ValueError, 'duplicate feed'):
            compare(control, treatment)


if __name__ == '__main__':
    unittest.main()
