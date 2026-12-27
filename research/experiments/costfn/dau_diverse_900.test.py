"""No-engine controls for the 900 distinct-reader DAU burst (DAU-DIVERSE-900.md)."""
import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import arm_f_cloud as cloud
import dau_diverse_fanout as fanout
import dau_portable64_boot as boot
from dau_read_spool import collect
from dau_prepared_replay import stage_reserve
import dau_serving_bundle as serving
import dau_sustain_cell_policy as policy
import dau_sustain_readers as readers
from dau_sustain_memory import compact_budget
import dau_sustain_scope_proof as scope
import dau_sustain_workload as wl
from dau_sustain_timed import assign_readers
from engagement_window import SECONDS, TASK_RULES

CAL = dict(name='CAL', duration_s=120, rate=2.9)
BURST = dict(name='CAL-BURST', duration_s=60, rate=15.0)


class ReaderScale(unittest.TestCase):
    def test_rebalance_keeps_host_reserve(self):
        g = serving.GIB
        budget = compact_budget(31824452 * 1024, capped32=True, rebalance=True)
        self.assertEqual((budget['api_bytes'], budget['container_bytes'], budget['server_bytes']), (8*g, 18*g, 14*g))
        self.assertGreaterEqual(budget['unassigned_bytes'], 3.75*g)
        with self.assertRaisesRegex(ValueError, 'unassigned'):
            compact_budget(30*g, capped32=True, rebalance=True)

    def test_sixteen_workers_keep_one_hundred_twenty_eight_slots(self):
        approval = dict(purpose='DAU_SUSTAINED_CONTRACT_RATE', dau_overnight=True,
            dau_calibration_utilization=True, dau_windowed_preparation=True, dau_peak_only=True,
            dau_prepared_snapshot_id=cloud.PREPARED_DAU, dau_portable_64='a' * 64,
            dau_serving_profile=serving.SIXTEEN, dau_envelope=serving.COMPACT_CAPS)
        profile = serving.headroom_enabled(approval)
        self.assertEqual(serving.ports(profile), tuple(range(6101, 6117)))
        self.assertEqual(serving.worker_layout(profile)[1:], [(port, 'read', 8) for port in range(81, 97)])
        self.assertEqual(serving.pool_size(profile, 'read'), 16)
        with self.assertRaisesRegex(ValueError, 'peak-only compact'):
            serving.headroom_enabled(dict(approval, dau_peak_only=False))

    def test_spool_custody_includes_every_scaled_worker(self):
        with TemporaryDirectory() as directory:
            cell = Path(directory)
            for i in range(1, 17):
                shard = cell / 'fanout-state' / 'read-workers' / str(i)
                shard.mkdir(parents=True)
                (shard / 'read-spool-status.json').write_text(json.dumps(dict(accepted=0, written=0, lost=0, error=None)))
                (shard / 'read-spool.jsonl').touch()
            self.assertEqual(len(collect(cell, [], workers=16)), 16)
            (shard / 'read-spool-status.json').write_text(json.dumps(dict(accepted=0, written=0, lost=1, error=None)))
            with self.assertRaisesRegex(ValueError, 'overflowed'):
                collect(cell, [], workers=16)


class FanoutExtension(unittest.TestCase):
    def test_extends_worker_copy_but_refuses_incomplete_or_conflicting_counts(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            base = root / fanout.BASE
            base.parent.mkdir()
            original = dict(group_members={'old': 32, 'other': 2000})
            base.write_text(json.dumps(original))
            bundle = dict(scope_proof=dict(binding=dict(canonical_generation='gen'),
                routes={'a': dict(groups=['old', 'new'])}))
            receipt = root / fanout.RECEIPT
            binding = dict(host=7, generation='gen', base_sha256=fanout.digest(base))
            for invalid in ({'old': 32}, {'old': 31, 'new': 9}, {'old': 32, 'new': 0}):
                receipt.write_text(json.dumps(dict(binding=binding, group_members=invalid)))
                with self.assertRaisesRegex(ValueError, 'exact certified reader domain'):
                    fanout.overlay(root, dict(droplet_id=7, dau_fanout_extension=fanout.digest(receipt)), bundle)
            receipt.write_text(json.dumps(dict(binding=binding, group_members={'old': 32, 'new': 9})))
            approval = dict(droplet_id=7, dau_fanout_extension=fanout.digest(receipt))
            self.assertEqual(fanout.overlay(root, approval, bundle)['group_members'],
                {'old': 32, 'other': 2000, 'new': 9})
            self.assertEqual(json.loads(base.read_text()), original)


class ScratchTables(unittest.TestCase):
    def test_extended_domain_uses_distinct_tables_and_receipt_labels(self):
        from unittest.mock import Mock

        writer = Mock()
        writer.query.return_value = (None, 'scan')
        writer.rows.return_value = ([{'doc_id': 'test-doc'}], 'census')
        writer.native.side_effect = lambda query_id: dict(query_id=query_id, type='QueryFinish', exception_code=0)
        scope.prepare_independent_keys(writer, ['test-doc'], namespace='dau_900_oracle')
        statements = [call.args for call in writer.query.call_args_list + writer.rows.call_args_list]
        self.assertTrue(all(label.startswith('dau_900_oracle_') for label, _ in statements))
        self.assertTrue(all(scope.REFERENCE_IDS not in statement and scope.RAW_KEYS not in statement
            for _, statement in statements))
        self.assertIn('INSERT INTO dau_900_oracle_ref_keys', statements[3][1])
        sql = scope.bounded_independent_oracle('comments', ['following'], 'reader', ['test-doc'],
            raw_keys='dau_900_oracle_ref_keys')
        self.assertIn('dau_900_oracle_ref_keys', sql)
        self.assertNotIn(scope.RAW_KEYS, sql)


def census_rows(n=20000):
    rows = []
    for i in range(n):
        key = 'user-%05d' % i
        rows.append(dict(reader=key, groups=['web10/groups/users/creator-%04d/followers' % (i % 40)],
            nonself_with_posts=1))
    return rows


class SelectionPrefix(unittest.TestCase):
    def test_900_keeps_the_sealed_150_as_a_strict_prefix(self):
        rows = census_rows()
        short = readers.selection(rows)
        long = readers.selection(rows, wl.DIVERSE_READERS)
        self.assertEqual(len(short), wl.READERS)
        self.assertEqual(len(long), wl.DIVERSE_READERS)
        self.assertEqual(short, long[:wl.READERS])

    def test_insufficient_census_refuses_not_relaxes(self):
        self.assertEqual(readers.selection(census_rows(90), wl.DIVERSE_READERS), [])

    def test_default_selection_stays_the_sealed_population(self):
        self.assertEqual(len(readers.selection(census_rows())), wl.READERS)


class Schedule(unittest.TestCase):
    def test_burst_offers_each_of_900_readers_exactly_once(self):
        entries = list(assign_readers([BURST], [dict(index=i, reader='r%d' % i, groups=['g'])
            for i in range(wl.DIVERSE_READERS)]))
        self.assertEqual([e['reader_index'] for e in entries], list(range(wl.DIVERSE_READERS)))
        self.assertEqual(len(entries), wl.DIVERSE_READERS)

    def test_average_offers_distinct_readers_within_the_900_set(self):
        entries = list(assign_readers([CAL], [dict(index=i, reader='r%d' % i, groups=['g'])
            for i in range(wl.DIVERSE_READERS)]))
        self.assertEqual(len(entries), 348)
        self.assertEqual(len({e['reader_index'] for e in entries}), 348)

    def test_sealed_150_schedule_is_unchanged(self):
        population = [dict(index=i, reader='r%d' % i, groups=['g']) for i in range(wl.READERS)]
        entries = list(assign_readers([BURST], population))
        # Six cycles of the frozen 150-reader round robin; nothing else moves.
        self.assertEqual([e['reader_index'] for e in entries], [i % wl.READERS for i in range(900)])
        self.assertEqual(entries[150]['reader_index'], 0)


class LeasePinning(unittest.TestCase):
    def test_peak_only_reserve_is_stage_specific(self):
        lease = dict(self.diverse_lease(), dau_peak_only=True)
        cloud.validate(lease)
        self.assertEqual(stage_reserve(lease, 'scope').total_seconds(), 9000)
        self.assertEqual(stage_reserve(lease, 'workload').total_seconds(), 900)
        self.assertEqual(stage_reserve(self.diverse_lease(), 'workload').total_seconds(), 3300)
        with self.assertRaisesRegex(ValueError, 'peak-only'):
            cloud.validate(dict(lease, costfn_task_id=cloud.DAU_CAPPED_TASK))

    def diverse_lease(self, created=1000):
        return dict(name='web10-fanout-f-0123456789ab', tag='web10-fanout-f-0123456789ab',
            configuration='F', costfn_task_id=cloud.DAU_DIVERSE_TASK, costfn_run_rules=TASK_RULES,
            portable_snapshot_id=cloud.PREPARED_DAU, account_uuid='test-account',
            size=cloud.DAU_CAPPED_SKU, region='atl1', max_usd=25, hourly_usd=cloud.DAU_CAPPED_HOURLY,
            created_epoch=created, deadline=created + SECONDS,
            budget_deadline=created + cloud.DAU_DIVERSE_SECONDS)

    def test_diverse_budget_window_is_twelve_hours(self):
        lease = self.diverse_lease()
        cloud.validate(lease)
        self.assertTrue(cloud.portable_replay(lease))
        self.assertTrue(cloud.memory_capped(lease))
        self.assertTrue(cloud.ram_ceiling(lease))
        for mismatch in [dict(budget_deadline=lease['created_epoch'] + cloud.DAU_PORTABLE64_SECONDS),
                         dict(size=cloud.DAU_PORTABLE64_SKU), dict(hourly_usd=cloud.DAU_PORTABLE64_HOURLY),
                         dict(region='nyc1'), dict(max_usd=26)]:
            with self.assertRaisesRegex(ValueError, 'exact owned Config F'):
                cloud.validate(dict(lease, **mismatch))

    def test_other_portable_tasks_keep_the_six_hour_pin(self):
        lease = dict(self.diverse_lease(), costfn_task_id=cloud.DAU_CAPPED_TASK, cache_arm='on')
        lease['budget_deadline'] = lease['created_epoch'] + cloud.DAU_PORTABLE64_SECONDS
        cloud.validate(lease)
        with self.assertRaisesRegex(ValueError, 'exact owned Config F'):
            cloud.validate(dict(lease, budget_deadline=lease['created_epoch'] + cloud.DAU_DIVERSE_SECONDS))


class BootPredecessor(unittest.TestCase):
    def cache_pair_source(self):
        return dict(name='web10-fanout-f-0123456789ab', tag='web10-fanout-f-0123456789ab',
            configuration='F', costfn_task_id=cloud.DAU_CAPPED_TASK, costfn_run_rules=TASK_RULES,
            portable_snapshot_id=cloud.PREPARED_DAU, account_uuid='test-account',
            size=cloud.DAU_CAPPED_SKU, region='atl1', max_usd=25, hourly_usd=cloud.DAU_CAPPED_HOURLY,
            created_epoch=1000, deadline=1000 + SECONDS,
            budget_deadline=1000 + cloud.DAU_PORTABLE64_SECONDS, cache_arm='on',
            ssh_source_cidr='1.2.3.4/32',
            droplet_id=625731343, cleanup_verified=True)

    def test_diverse_requires_the_closed_cache_pair_guest_and_detached_volume(self):
        source = self.cache_pair_source()
        with TemporaryDirectory() as directory:
            (Path(directory) / '.local' / 'state' / 'web10-research').mkdir(parents=True)
            state = Path(directory) / 'state.json'
            source_file = Path(directory) / 'source.json'
            source_file.write_text(json.dumps(source))
            sizes = [dict(slug=cloud.DAU_CAPPED_SKU, vcpus=32, memory=65536, disk=80, price_hourly=cloud.DAU_CAPPED_HOURLY,
                          available=True, regions=['atl1'])]
            with patch.object(cloud, 'account'), patch.object(cloud, 'api',
                    side_effect=[[], sizes]), patch.object(boot, 'one') as one, \
                    patch('pathlib.Path.home', return_value=Path(directory)):
                one.return_value = dict(id=boot.RETAINED_VOLUME, name='web10-dau64-dest-20261130',
                    region={'slug': 'atl1'}, size_gigabytes=400)
                private, lease = boot.prepare(source_file, state, diverse=True)
                self.assertEqual(lease['costfn_task_id'], cloud.DAU_DIVERSE_TASK)
                self.assertEqual(lease['budget_deadline'] - lease['created_epoch'], cloud.DAU_DIVERSE_SECONDS)
                self.assertNotIn('cache_arm', lease)
                cloud.validate(lease)
                self.assertTrue((private / 'lease.json').is_file())
            with patch.object(cloud, 'account'), patch.object(cloud, 'api', return_value=[]), \
                    patch.object(boot, 'one') as one:
                one.return_value = dict(id=boot.RETAINED_VOLUME, name='web10-dau64-dest-20261130',
                    region={'slug': 'atl1'}, size_gigabytes=400, droplet_ids=[1])
                with self.assertRaisesRegex(ValueError, 'detached Atlanta volume'):
                    boot.prepare(source_file, state, diverse=True)
            with patch.object(cloud, 'account'), patch.object(cloud, 'api', return_value=[]), \
                    patch.object(boot, 'one') as one:
                wrong = dict(source, droplet_id=625625746, cleanup_verified=True)
                source_file.write_text(json.dumps(wrong))
                one.return_value = dict(id=boot.RETAINED_VOLUME, name='web10-dau64-dest-20261130',
                    region={'slug': 'atl1'}, size_gigabytes=400)
                with self.assertRaisesRegex(ValueError, 'closed Atlanta predecessor'):
                    boot.prepare(source_file, state, diverse=True)


class CellPopulation(unittest.TestCase):
    def approval(self, diverse):
        value = dict(purpose='DAU_SUSTAINED_CONTRACT_RATE', dau_overnight=True,
            dau_reader_criterion=readers.CRITERION, composition_admitted=True)
        if diverse:
            value['dau_diverse_readers'] = wl.DIVERSE_READERS
        return value

    def proof(self, n, *, prior=True):
        value = dict(routes={('user-%05d' % i): dict(index=i, groups=['g'],
            readable_by_kind={'main': {'posts': ['g']}, 'reactions': {'reactions': ['g']},
                'comments': {'comments': ['g']}}, routes={}) for i in range(n)})
        if prior:
            value['prior_proof'] = dict(reused_scopes=750)
        return value

    def test_900_proof_requires_the_certified_predecessor(self):
        writers = dict(provider='web10', discover='web10/groups/web10/discover',
            actors=[dict(reader='writer-%03d' % i, groups=['web10/groups/users/writer-%03d/followers' % i,
                'web10/groups/web10/discover']) for i in range(wl.WRITER_ACTORS)])
        policy.validate(self.approval(True), self.proof(wl.DIVERSE_READERS), writers)
        with self.assertRaisesRegex(ValueError, 'certify its sealed predecessor'):
            policy.validate(self.approval(True), self.proof(wl.DIVERSE_READERS, prior=False), writers)

    def test_sealed_150_proof_stays_valid_without_the_prior_field(self):
        writers = dict(provider='web10', discover='web10/groups/web10/discover',
            actors=[dict(reader='writer-%03d' % i, groups=['web10/groups/users/writer-%03d/followers' % i,
                'web10/groups/web10/discover']) for i in range(wl.WRITER_ACTORS)])
        policy.validate(self.approval(False), self.proof(wl.READERS), writers)
        with self.assertRaisesRegex(ValueError, 'complete certified reader population'):
            policy.validate(self.approval(True), self.proof(wl.READERS), writers)

    def test_population_rejects_unadmitted_sizes(self):
        approval = self.approval(True)
        approval['dau_diverse_readers'] = 450
        with self.assertRaisesRegex(ValueError, 'admitted'):
            policy.population(approval)


if __name__ == '__main__':
    unittest.main()
