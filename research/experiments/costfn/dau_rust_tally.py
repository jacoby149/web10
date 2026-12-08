"""Experiment-only owner of the opt-in, already-compiled Rust tally seam."""
from importlib.machinery import ExtensionFileLoader
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from time import perf_counter_ns, thread_time_ns

import sqlglot
from sqlglot import exp

HOST_DIR = '/opt/dau-rust-tally'
GUEST_MODULE = '/dau-rust-tally/dau_rust_tally.abi3.so'
MODES = ('shadow', 'rust')


def enabled(admission):
    mode = admission.get('dau_rust_tally')
    if admission.get('dau_forms_only') and mode != 'rust':
        raise ValueError('generic-only cache requires the admitted Rust follow-up')
    if mode is None:
        return None
    if (mode not in MODES or admission.get('dau_valkey_cache') is not True
            or admission.get('dau_peak_only') is not True or admission.get('dau_diverse_readers') != 900
            or admission.get('dau_memory_rebalance') is not True or admission.get('dau_no_app_cache') is True):
        raise ValueError('Rust tally is limited to the admitted matched Valkey diagnostic')
    return mode


def normalized(sql):
    tree = sqlglot.parse_one(sql, read='clickhouse')
    for paren in list(tree.find_all(exp.Paren)):
        paren.replace(paren.this)
    return tree


def load(path=GUEST_MODULE):
    path = Path(path)
    loader = ExtensionFileLoader('dau_rust_tally', str(path))
    spec = spec_from_file_location('dau_rust_tally', str(path), loader=loader)
    native = module_from_spec(spec)
    loader.exec_module(native)
    return native.rewrite_tally


def renderer(original, count, mode, native=None):
    native = load() if native is None else native

    def rewrite(compiled, pointers, profiles, scope, scopes, *, uniform, table):
        if not uniform or table != 'engagement_documents' or set(scopes) != {'posts', 'comments', 'reactions'}:
            raise ValueError('Rust tally requires the frozen uniform scope family')
        picks = [(p['author_key'], p['doc_id'], p['group_id']) for p in pointers]
        keys = tuple(scopes[name] for name in ('reactions', 'posts', 'comments'))
        wall, cpu = perf_counter_ns(), thread_time_ns()
        sql = native(compiled, picks, list(profiles), keys)
        count('rust_tally', 'wall_ns', perf_counter_ns() - wall)
        count('rust_tally', 'cpu_ns', thread_time_ns() - cpu)
        count('rust_tally', 'rendered')
        if mode == 'shadow':
            expected = original(compiled, pointers, profiles, scope, scopes, uniform=uniform, table=table)
            if normalized(expected) != normalized(sql):
                raise ValueError('Rust tally diverged from the Python AST')
            count('rust_tally', 'shadow_exact')
        return sql

    return rewrite
