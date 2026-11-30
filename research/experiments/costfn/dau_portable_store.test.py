"""Offline portable-store controls; no Docker, provider, or mounted device."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import dau_portable_store as portable


class PortableStoreTests(unittest.TestCase):
    def test_inventory_captures_bytes_modes_and_links_without_following(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'a').write_bytes(b'abc')
            (root / 'a').chmod(0o640)
            os.link(root / 'a', root / 'b')
            (root / 'c').symlink_to('/var/lib/clickhouse/store/old-part')
            rows = portable.inventory(root)
            self.assertEqual(rows['a'], [0o640, os.getuid(), os.getgid(), 'file', 3, portable.digest(root / 'a')])
            self.assertEqual(rows['b'][3:], ['hardlink', 'a'])
            self.assertEqual(rows['c'][3:], ['link', '/var/lib/clickhouse/store/old-part'])

    def test_verify_refuses_changes_and_missing_data(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for label in portable.TREES:
                (root / label).mkdir()
                (root / label / 'known').write_text(label)
            bundle = root / 'sealed-source.bundle'
            bundle.write_bytes(b'source')
            manifest = root / 'manifest.json'
            portable.save(manifest, dict(format=portable.FORMAT, snapshot=portable.SNAPSHOT, seal=portable.SEAL,
                revision=portable.SEALED_REVISION, source_bundle_sha256=portable.digest(bundle),
                trees={name: portable.inventory(root / name) for name in portable.TREES}))
            with patch.object(portable, 'check_seal'):
                expected = portable.digest(manifest)
                self.assertEqual(portable.verify(root, expected)['format'], portable.FORMAT)
                with self.assertRaisesRegex(ValueError, 'off-host digest'):
                    portable.verify(root, '0' * 64)
                (root / 'clickhouse/known').write_text('clickhousE')
                with self.assertRaisesRegex(ValueError, 'portable tree mismatch: clickhouse'):
                    portable.verify(root, expected)

    def test_overlay_rehomes_only_intended_paths(self):
        work = Path('/mnt/portable/working')
        original = json.loads('''{"services":{"clickhouse":{"image":"pinned","volumes":[
            "clickhouse-data:/var/lib/clickhouse",
            "/opt/dau-after-1722/dau-memory.xml:/etc/config.xml:ro",
            {"type":"bind","source":"/opt/fanout/input","target":"/input","read_only":true},
            "../../../clickhouse-init:/init:ro"]},"minio":{}}}''')
        value = portable.overlay_for(work, original)
        self.assertEqual(value['services']['clickhouse']['image'], 'pinned')
        binds = value['services']['clickhouse']['volumes']
        self.assertEqual(binds[1:2], ['/mnt/portable/working/run/dau-memory.xml:/etc/config.xml:ro'])
        self.assertEqual(binds[2]['source'], str(work / 'input'))
        self.assertTrue(binds[2]['read_only'])
        self.assertEqual(binds[3], '../../../clickhouse-init:/init:ro')
        for name in ('minio', 'clickhouse'):
            self.assertEqual(value['volumes'][name + '-data']['driver_opts'],
                dict(type='none', o='bind', device=str(work / name)))

    def test_stopped_project_and_volume_identity_are_required(self):
        with tempfile.TemporaryDirectory() as tmp:
            expected = portable.PROJECT + '_clickhouse-data'
            data = dict(Name=expected, Driver='local', Scope='local', Mountpoint=tmp, Labels={
                'com.docker.compose.project': portable.PROJECT, 'com.docker.compose.volume': 'clickhouse-data'})
            with patch.object(portable, 'stdout', side_effect=[json.dumps([data]), '']):
                self.assertEqual(portable.docker_volume('clickhouse-data'), Path(tmp).resolve())
            with patch.object(portable, 'stdout', side_effect=[json.dumps([data]), 'running-container']):
                with self.assertRaisesRegex(ValueError, 'running container'):
                    portable.docker_volume('clickhouse-data')
            data['Labels']['com.docker.compose.project'] = 'other-application'
            with patch.object(portable, 'stdout', return_value=json.dumps([data])):
                with self.assertRaisesRegex(ValueError, 'not the sealed local Docker volume'):
                    portable.docker_volume('clickhouse-data')

    def test_timeout_readback_receipts_only_the_committed_identity(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            portable.save(root / 'host.json', dict(id=41, ip='192.0.2.41'))
            lease = dict(droplet_id=41, deadline=123456)
            provider = [dict(status='active', image=dict(id=int(portable.SNAPSHOT)))]
            sha = 'c' * 64
            reply = subprocess.CompletedProcess([], 0, stdout=sha + '\n')
            with (patch.object(portable, 'lease_root', return_value=(root, lease)),
                  patch('arm_f_cloud.account'), patch('arm_f_cloud.api', return_value=provider),
                  patch('arm_f_cloud.owned', return_value=True),
                  patch.object(portable, 'run', side_effect=[subprocess.TimeoutExpired('ssh', 1800), reply]) as calls):
                portable.export(root / 'state', Path('/mnt/transfer'), Path('/dev/volume'))
            self.assertIn('web10-dau-prepared.incomplete', calls.call_args.args[-1])
            self.assertIn('committed export identity mismatch', calls.call_args.args[-1])
            self.assertEqual(portable.read(root / 'portable-export.json')['manifest_sha256'], sha)


if __name__ == '__main__':
    unittest.main()
