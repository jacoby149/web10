"""Offline fences for the paid portable destination (no provider calls)."""
import unittest
from unittest.mock import patch
from pathlib import Path
from tempfile import TemporaryDirectory
import json

import arm_f_cloud as cloud
import dau_portable64_boot as boot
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

    def test_slot_comparison_rejects_wrong_predecessor_or_attached_volume(self):
        with TemporaryDirectory() as directory, patch.object(cloud, 'account'), patch.object(boot, 'one') as one:
            source = Path(directory) / 'source.json'
            state = Path(directory) / 'state.json'
            source.write_text(json.dumps(dict(self.lease(), droplet_id=624785188)))
            with self.assertRaisesRegex(ValueError, 'closed Atlanta predecessor'):
                boot.prepare(source, state, slot_comparison=True)
            source.write_text(json.dumps(dict(self.lease(), droplet_id=624785188, cleanup_verified=True)))
            one.return_value = dict(id=boot.RETAINED_VOLUME, name='web10-dau64-dest-20261130',
                region={'slug': 'atl1'}, size_gigabytes=400, droplet_ids=[1])
            with self.assertRaisesRegex(ValueError, 'detached Atlanta volume'):
                boot.prepare(source, state, slot_comparison=True)
            self.assertFalse(state.exists())


if __name__ == '__main__':
    unittest.main()
