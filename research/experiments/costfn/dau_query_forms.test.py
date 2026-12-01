"""Offline compiler parity and versioned cache controls; no engine I/O."""
from pathlib import Path
import tempfile
import unittest

from app.v3.services.safe_query import UnsafeQueryError, build_safe_query
from dau_query_forms import SERVICES, TARGET, form_compiler, registry
from dau_shared_cache import SharedCache, resolution


class Forms(unittest.TestCase):
    def test_all_captured_forms_are_byte_identical_across_readers(self):
        with tempfile.TemporaryDirectory() as tmp:
            cache = SharedCache(Path(tmp) / 'cache.db')
            other = SharedCache(cache.path)
            events = []
            inside = False
            def count(kind, status):
                events.append((kind, status))
            era = cache.observe_version('canonical-v1')
            def version(reader):
                return era, 'canonical-v1', reader
            forms = registry()
            first = form_compiler(build_safe_query, cache, version, count, lambda: inside, forms)
            second = form_compiler(build_safe_query, other, version, count, lambda: inside, forms)
            for form in forms:
                inside = form.binder
                svc = form.name.removeprefix('prepare-')
                keys = [svc] if inside else SERVICES
                for ix, compile in enumerate((first, second), 1):
                    ids = [f'12345678-1234-1234-1234-{n:012d}' for n in range(1, ix+1)]
                    sql = form.sample().replace(f"'{TARGET}'", ', '.join(f"'{value}'" for value in ids))
                    readable = {key: [f'origin.test/groups/users/{key}{ix}/followers'] for key in keys}
                    opts = dict(member_key=f'reader{ix}', allowed_services=frozenset(keys), max_limit=500,
                        document_ids_by_service={svc: ids} if inside else None)
                    self.assertEqual(compile(sql, readable, **opts), build_safe_query(sql, readable, **opts))
            self.assertEqual(sum(s == 'hit' for _, s in events), len(forms))
            self.assertEqual(sum(s == 'miss' for _, s in events), len(forms))

    def test_forms_do_not_borrow_readable_groups_or_service_approval(self):
        with tempfile.TemporaryDirectory() as tmp:
            cache = SharedCache(Path(tmp) / 'cache.db')
            events = []
            form, *_ = registry()
            bound = form_compiler(build_safe_query, cache, lambda _: (1, 'v1', 'r'),
                lambda k, s: events.append((k, s)), lambda: False)
            groups = {svc: ['group-safe'] for svc in SERVICES}
            bound(form.source, groups, member_key='reader', allowed_services=frozenset(SERVICES))
            groups['profile'] = []
            self.assertEqual(bound(form.source, groups, member_key='reader', allowed_services=frozenset(SERVICES)),
                build_safe_query(form.source, groups, member_key='reader', allowed_services=frozenset(SERVICES)))
            with self.assertRaises(UnsafeQueryError):
                bound(form.source, groups, member_key='reader', allowed_services=frozenset({'posts'}))
            self.assertEqual([s for _, s in events], ['miss', 'miss'])

    def test_versioned_resolution_and_probation_keep_hot_bytes(self):
        with tempfile.TemporaryDirectory() as tmp:
            cache = SharedCache(Path(tmp) / 'cache.db', probation=42, hot=64)
            fingerprint, epoch = 'v1', cache.observe_version('v1')
            events = []
            render = resolution(cache, lambda: (epoch, fingerprint, 'r1'), lambda k, s: events.append(s),
                'route', lambda text: text)
            self.assertEqual(render('hot'), 'hot')
            self.assertEqual(render('hot'), 'hot')
            for number in range(50):
                render(f'sweep-{number:02d}')
            render('hot')
            self.assertEqual(events[-1], 'hit')
            fingerprint = 'v2'
            epoch = cache.observe_version(fingerprint)
            self.assertEqual(epoch, 2)
            render('hot')
            self.assertEqual(events[-1], 'miss')
            self.assertEqual(cache.observe_version('v1'), 3)

    def test_busy_derived_store_returns_fresh_output_not_a_fatal_error(self):
        with tempfile.TemporaryDirectory() as tmp:
            cache = SharedCache(Path(tmp) / 'cache.db')
            holder = SharedCache(cache.path)
            events = []
            def count(kind, state):
                events.append((kind, state))
            self.assertEqual(cache.observe_version('v1'), 1)
            cache.obtain('form', 1, 'v1', 'existing', lambda: 'safe form', count)
            with holder.write():
                self.assertEqual(cache.obtain('form', 1, 'v1', 'existing', lambda: self.fail(), count), 'safe form')
                self.assertEqual(cache.obtain('form', 1, 'v1', 'fresh', lambda: 'recompiled', count), 'recompiled')
                self.assertIsNone(cache.observe_version('v2'))
            self.assertIn(('form', 'write_deferred'), events)
            self.assertEqual(cache.observe_version('v2'), 2)


if __name__ == '__main__':
    unittest.main()
