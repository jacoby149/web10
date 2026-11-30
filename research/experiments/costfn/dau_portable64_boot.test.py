"""Offline fences for the paid portable destination (no provider calls)."""
import unittest

import arm_f_cloud as cloud
from engagement_window import SECONDS, TASK_RULES


class PortableHost(unittest.TestCase):
    def lease(self):
        return dict(name='web10-fanout-f-0123456789ab', tag='web10-fanout-f-0123456789ab',
            configuration='F', costfn_task_id=cloud.DAU_PORTABLE64_TASK, costfn_run_rules=TASK_RULES,
            portable_snapshot_id=cloud.PREPARED_DAU, account_uuid='test-account', size=cloud.DAU_PORTABLE64_SKU,
            region='atl1', max_usd=25, hourly_usd=cloud.DAU_PORTABLE64_HOURLY,
            created_epoch=1000, deadline=1000 + SECONDS, budget_deadline=1000 + cloud.DAU_PORTABLE64_SECONDS)

    def test_exact_destination_and_backstop(self):
        lease = self.lease()
        cloud.validate(lease)
        self.assertTrue(cloud.portable64(lease))
        self.assertFalse(cloud.prepared_dau(lease))
        for mismatch in [dict(size='c-32'), dict(region='nyc1'), dict(portable_snapshot_id='255003176'),
                         dict(budget_deadline=lease['deadline']), dict(max_usd=26)]:
            with self.assertRaisesRegex(ValueError, 'exact owned Config F'):
                cloud.validate(dict(lease, **mismatch))


if __name__ == '__main__':
    unittest.main()
