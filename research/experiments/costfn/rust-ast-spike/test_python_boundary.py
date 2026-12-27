"""Local cross-language parity and call-inclusive timings (no cache or database)."""
import argparse
from importlib.util import module_from_spec, spec_from_file_location
from importlib.machinery import ExtensionFileLoader
import json
from pathlib import Path
from statistics import median
from time import perf_counter_ns

from bench import load_fixture, normalized


def load_extension(path):
    loader = ExtensionFileLoader('dau_rust_tally', str(path.resolve()))
    spec = spec_from_file_location(loader.name, path, loader=loader)
    module = module_from_spec(spec)
    loader.exec_module(module)
    return module


def parity(extension):
    from engagement_tally_queries import main

    base = load_fixture()
    alternate = load_fixture('second-reader', ('allowed', 'second-group'))
    single = [('alice', 'post-a', 'allowed')]
    page = [(f'author-{i}', f'post-{i}', 'allowed' if i % 2 == 0 else 'second-group') for i in range(21)]
    profiles = [(a, f'profile-{i}') for i, (a, _, _) in enumerate(page)]
    cases = [
        ('single', base, single, [('alice', 'profile-a')]),
        ('no-profile', base, single, []),
        ('full-page', alternate, page, profiles),
        ('overlapping-document-ids', alternate,
            [('alice', 'same-id', 'allowed'), ('bob', 'same-id', 'second-group'),
                ('alice', 'same-id', 'second-group')], [('alice', 'p-a'), ('bob', 'p-b')]),
        ('data-encoded-literals', base, [("a'lice", 'p\\ath–雪', 'allowed')], [("a'lice", 'p–雪')]),
    ]
    out = {}
    for i, (name, sql, posts, pairs) in enumerate(cases, start=1):
        scopes = {name: f'{i + j:064x}' for j, name in enumerate(('reactions', 'posts', 'comments'))}
        pointers = [dict(author_key=a, doc_id=d, group_id=g) for a, d, g in posts]
        rust = (sql, posts, pairs, tuple(scopes.values()))
        python = (sql, pointers, pairs, scopes['reactions'], scopes)
        expected = main(*python, uniform=True, table='engagement_documents')
        actual = extension.rewrite_tally(*rust)
        if normalized(expected) != normalized(actual):
            raise AssertionError(f'{name}: Rust SQL AST differs from the unchanged Python stage')
        out[name] = (rust, python)

    for posts, pairs, scopes in [([], [], ('a' * 64,) * 3), (single, [], ('bad',) * 3)]:
        try:
            extension.rewrite_tally(base, posts, pairs, scopes)
        except ValueError:
            continue
        raise AssertionError('unsupported boundary input accepted')
    return out


def measure(extension, cases, rounds, batches):
    from engagement_tally_queries import main

    def timed(fn):
        for _ in range(3):
            fn()
        start = perf_counter_ns()
        for _ in range(rounds):
            fn()
        return (perf_counter_ns() - start) / (rounds * 1e6)

    results = {}
    for name in ('single', 'full-page'):
        rust, python = cases[name]

        def rust_call():
            return extension.rewrite_tally(*rust)

        def python_call():
            return main(*python, uniform=True, table='engagement_documents')

        timings = {'python': [], 'rust': []}
        calls = [('python', python_call), ('rust', rust_call)]
        for i in range(batches):
            for label, fn in calls if i % 2 == 0 else reversed(calls):
                timings[label].append(timed(fn))
        py, rs = (median(timings[label]) for label in ('python', 'rust'))
        results[name] = dict(python_ms=py, rust_ms=rs, speedup=py / rs)
    return results


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('extension', type=Path)
    parser.add_argument('--rounds', type=int, default=20)
    parser.add_argument('--batches', type=int, default=5)
    args = parser.parse_args()
    if min(args.rounds, args.batches) < 1:
        parser.error('rounds and batches must be positive')
    extension = load_extension(args.extension)
    cases = parity(extension)
    print(json.dumps(dict(passed=list(cases), unsupported_inputs_refused=2,
        timings=measure(extension, cases, args.rounds, args.batches)), indent=2))
