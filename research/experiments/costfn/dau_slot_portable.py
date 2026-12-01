"""Fresh controller state atop the banked disposable Atlanta control data."""
import argparse
from pathlib import Path

import dau_portable_store as store


MANIFEST = '7d718beeb2daead0bc24a8c09ed43a2db88f9b420c0bc7a2fee643d1abe33c67'
PRIOR_NATIVE = '67dc9966b15695f5a65ede5afc8eeca0ac0017e40f4a0ca137d6d8c77e54d6a3'
PRIOR_STATE = 'a2dfa2a79f9087e88420ca1b9e2239afa5bc936355d1777e55d02f4aff4cf328'
ASYNC_NATIVE = '23447fc2a1610fb3ce9be56d62f93e70cfb59883e4d03f61726049370186ae33'
ASYNC_STATE = '2551668d250f7a28bcc9556c4e784fbff58626f0d350e192761524b5aeb14f51'
PORTABLE_NATIVE = '854dbf7bcc594a3858c107cf4f16429a7ca3679ecc8cb10debeb095170b41613'
PORTABLE_STATE = 'fa9118a04872a3e918dbf2a08e5838d24655b0878556c353ebef0cf09ac75776'
EXPANDED_NATIVE = 'aa392a926205944ed851d61f6e121a3141acdaad9ef37ed8b8986f83e5b87a8c'
EXPANDED_STATE = '8ceae31835cba52c4ea94077804cce00d0a139ad51d67e1d499c22d0cb9c8dd7'
DIRECT_NATIVE = '553b6dd88bf11ac0f0ad812e4d7325f1d1d24b543859731797527520ddbcea42'
DIRECT_STATE = '8e977b67b40bb982b43cd87aa23901b0df3b6fc7fdf92ad383ffb3ce5c338836'
DIRECT_REFRESH_SHA = '8c3c3583753a4540efc3473fb8d76e951f4c2e49399677554fcd77bdd005c1d1'


def prepare(mount, device, custody, *, asynchronous=False, ingress=False, direct=False, stdout=False):
    mount = store.mounted_storage(mount, device)
    previous, work = ('dau-slots-treatment', 'dau-handler-async') if asynchronous else ('dau-slots-control', 'dau-handler-ledger')
    if ingress:
        # The later treatment DB retains a prior ledger refresh. Reuse the
        # earlier disposable native store with the sealed event population.
        previous, work = 'dau-working', 'dau-handler-ingress-rebound'
    if direct:
        previous, work = 'dau-slots-expanded', 'dau-direct-ingress'
    if stdout:
        previous, work = 'dau-direct-ingress', 'dau-deferred-stdout'
    package, previous, work = mount / 'web10-dau-prepared', mount / previous, mount / work
    engine_root = mount / 'dau-slots-expanded' if stdout else previous
    if any(path.is_symlink() for path in (package, previous, engine_root, engine_root / 'clickhouse', work)):
        raise ValueError('all data roots must be the named real directories')
    wanted = {'native': ASYNC_NATIVE, 'state': ASYNC_STATE} if asynchronous else {'native': PRIOR_NATIVE, 'state': PRIOR_STATE}
    if ingress:
        wanted = {'native': PORTABLE_NATIVE, 'state': PORTABLE_STATE}
    if direct:
        wanted = {'native': EXPANDED_NATIVE, 'state': EXPANDED_STATE}
    if stdout:
        wanted = {'native': DIRECT_NATIVE, 'state': DIRECT_STATE}
    if custody != wanted:
        raise ValueError('prior stopped control archives must verify off-host')
    saved = store.read(previous / 'portable-work.json')
    audit = store.read(previous / 'run/cells/dau-sustain/live/writer-only-calibration.json')
    if (ingress or direct) and (previous / 'run/dau-delivery-refresh.json').exists():
        raise ValueError('ingress requires a predecessor without a later delivery refresh')
    if (saved.get('state_root') != str(previous / 'run') or saved.get('export_sha256') != MANIFEST
            or audit['counts'] != [{'inserts': 0, 'rows': 0}] or not (engine_root / 'clickhouse').is_dir()):
        raise ValueError('only the prior disposable control DB with zero reader writes may be rebound')
    for words in [('ps', '-aq'), ('volume', 'ls', '-q'), ('network', 'ls', '-q')]:
        if store.stdout('docker', *words, '--filter', 'label=com.docker.compose.project=' + store.PROJECT):
            raise ValueError('destination Docker project already exists')
    value = store.verify(package, MANIFEST)
    store.check_space([package / 'run', package / 'minio'], mount)
    work.mkdir(mode=0o700)
    for label in ('run', 'minio'):
        store.verified_copy(package / label, work / label, expected=value['trees'][label])
    (work / 'input').symlink_to(package / 'input', target_is_directory=True)
    state = work / 'run'
    if stdout:
        source = previous / 'run/dau-delivery-refresh.json'
        original_overlay = store.read(previous / 'run/portable.overlay.json')
        if (source.is_symlink() or store.digest(source) != DIRECT_REFRESH_SHA
                or original_overlay['volumes']['clickhouse-data']['driver_opts']['device'] != str(engine_root / 'clickhouse')):
            raise ValueError('direct-arm refresh receipt or disposable engine binding changed')
        (state / 'dau-prior-direct-refresh.json').write_bytes(source.read_bytes())
    for name, old, new in [('input', store.INPUT, '../input'),
            ('metadata', store.RUN / 'cells/infra-dau-parquet/metadata', 'cells/infra-dau-parquet/metadata'),
            ('metadata-parity', store.RUN / 'cells/infra-dau-parquet/metadata-parity', 'cells/infra-dau-parquet/metadata-parity')]:
        link = state / name
        if not link.is_symlink() or link.readlink() != old:
            raise ValueError('unexpected sealed state link: ' + name)
        link.unlink()
        link.symlink_to(new, target_is_directory=True)
    config = store.overlay_for(work, store.read(state / 'restore.overlay.json'))
    config['volumes']['clickhouse-data']['driver_opts']['device'] = str(engine_root / 'clickhouse')
    input_bind, = [mount for mount in config['services']['clickhouse']['volumes']
        if isinstance(mount, dict) and mount.get('target') == '/var/lib/clickhouse/user_files/input']
    if input_bind.get('source') != str(work / 'input') or input_bind.get('read_only') is not True:
        raise ValueError('sealed Parquet input must stay read only')
    compose = state / 'portable.overlay.json'
    store.save(compose, config)
    restored = store.read(state / 'restore.json')
    (state / 'restore.json').rename(state / 'restore.snapshot-source.json')
    store.save(state / 'restore.json', dict(restored, overlay=str(compose)))
    store.save(work / 'portable-work.json', dict(status='NATIVE_REVALIDATION_REQUIRED', export_sha256=MANIFEST,
        source_snapshot=store.SNAPSHOT, compose_overlay=str(compose), state_root=str(state), prior_archives=custody))
    print(work / 'portable-work.json', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mount', type=Path)
    parser.add_argument('device', type=Path)
    parser.add_argument('custody', type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--asynchronous', action='store_true')
    mode.add_argument('--ingress', action='store_true')
    mode.add_argument('--direct-ingress', action='store_true')
    mode.add_argument('--defer-stdout', action='store_true')
    parsed = parser.parse_args()
    prepare(parsed.mount, parsed.device, store.read(parsed.custody), asynchronous=parsed.asynchronous,
        ingress=parsed.ingress, direct=parsed.direct_ingress, stdout=parsed.defer_stdout)
