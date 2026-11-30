"""Cold-export the sealed research store, separate from its Docker host disk."""
import argparse
from datetime import UTC, datetime, timedelta
import hashlib
import json
import os
from pathlib import Path
import shlex
import shutil
import stat
import subprocess
import urllib.request


FORMAT = 'web10-dau-cold-export-v1'
SNAPSHOT = '257042090'
SEAL = '5f0f94833046ac2ef84479784caf252cc381a6f145784eab5709eb8977d0b361'
PROJECT = 'web10-costfn-frozen-satellite-dau-624558088'
RUN = Path('/opt/dau-after-1722')
INPUT = Path('/opt/fanout/input')
SEALED_REPO = Path('/opt/dau-source-4x64')
SEALED_REVISION = '534d579320de8bef626a949991072de973653d37'
TREES = ('run', 'input', 'clickhouse', 'minio')


def run(*command, **options):
    return subprocess.run(command, check=True, **options)


def stdout(*command):
    return run(*command, capture_output=True, text=True).stdout.strip()


def read(path):
    return json.loads(path.read_bytes())


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def save(path, value):
    with path.open('x', encoding='utf-8') as stream:
        json.dump(value, stream, sort_keys=True, indent=2)
        stream.write('\n')
        stream.flush()
        os.fsync(stream.fileno())


def durable_directory(path):
    fd = os.open(path, os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def inventory(root):
    """Check files, metadata, links and topology without following symlinks."""
    result, hardlinks = {}, {}
    device = root.stat().st_dev

    def visit(path):
        info = path.lstat()
        relative = path.relative_to(root).as_posix()
        if info.st_dev != device:
            raise ValueError('nested filesystem in exported tree: ' + relative)
        value = [stat.S_IMODE(info.st_mode), info.st_uid, info.st_gid]
        if stat.S_ISLNK(info.st_mode):
            value.extend(('link', os.readlink(path)))
        elif stat.S_ISDIR(info.st_mode):
            value.append('directory')
            for child in sorted(path.iterdir()):
                visit(child)
        elif stat.S_ISREG(info.st_mode):
            if info.st_nlink > 1 and info.st_ino in hardlinks:
                value.extend(('hardlink', hardlinks[info.st_ino]))
            else:
                if info.st_nlink > 1:
                    hardlinks[info.st_ino] = relative
                value.extend(('file', info.st_size, digest(path)))
        else:
            raise ValueError('unexpected special file in exported tree: ' + relative)
        result[relative] = value

    visit(root)
    return result


def verified_copy(source, target, *, expected=None):
    original = inventory(source) if expected is None else expected
    target.mkdir(mode=0o700)
    run('rsync', '-aHAXS', '--numeric-ids', '--', str(source) + '/', str(target) + '/')
    if inventory(target) != original:
        raise ValueError('cold copy did not preserve source bytes/metadata: ' + target.name)
    return original


def mounted_storage(mount, device):
    mount, device = mount.resolve(strict=True), device.resolve(strict=True)
    if not stat.S_ISBLK(device.stat().st_mode):
        raise ValueError('the named export device must be a block device')
    actual, fs = stdout('findmnt', '-rn', '-M', str(mount), '-o', 'SOURCE,FSTYPE').split()
    if Path(actual).resolve(strict=True) != device or fs not in ('ext4', 'xfs'):
        raise ValueError('exact external ext4 / XFS mount required')
    if mount.stat().st_dev == Path('/').stat().st_dev:
        raise ValueError('refusing to export onto the boot filesystem')
    return mount


def check_space(sources, mount):
    allocated = sum(int(stdout('du', '-sx', '-B1', '--', str(path)).split()[0]) for path in sources)
    # Allow filesystem overhead, the manifest and sparse extent differences.
    if shutil.disk_usage(mount).free < allocated + max(1024**3, allocated // 20):
        raise ValueError('insufficient free space for a verified external copy')


def check_seal(root):
    seal = root / 'dau-prepared-snapshot-seal.json'
    if digest(seal) != SEAL:
        raise ValueError('wrong sealed DAU snapshot or changed seal')
    value = read(seal)
    refs = {'oracle_index_sha256': 'dau-reader-oracles/oracle-index.json',
        'selection_sha256': 'dau-diverse-reader-selection.json', 'cell_bundle_sha256': 'dau-cell-bundle.json',
        'oracle_receipt_sha256': 'cells/dau-sustain/live/preparation-oracle-parity.json'}
    if any(digest(root / name) != value[key] for key, name in refs.items()):
        raise ValueError('sealed oracle, selection, or prepared cell changed')


def docker_volume(name):
    volume = PROJECT + '_' + name
    item, = json.loads(stdout('docker', 'volume', 'inspect', volume))
    labels = item['Labels']
    if item['Name'] != volume or item['Driver'] != 'local' or item['Scope'] != 'local' or (
            labels.get('com.docker.compose.project'), labels.get('com.docker.compose.volume')) != (PROJECT, name):
        raise ValueError('not the sealed local Docker volume: ' + name)
    if stdout('docker', 'ps', '-q', '--filter', 'volume=' + volume):
        raise ValueError('volume still has a running container: ' + name)
    path = Path(item['Mountpoint']).resolve(strict=True)
    if not path.is_dir():
        raise ValueError('missing sealed Docker data directory')
    return path


def pack(mount, device, host, deadline):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open('http://169.254.169.254/metadata/v1/id', timeout=3) as response:
        actual = int(response.read(32))
    if host == 624558088 or host != actual or os.geteuid() != 0:
        raise ValueError('fresh owned source droplet and root required for a cold copy')
    when = datetime.fromtimestamp(deadline, UTC)
    actual_timer = stdout('systemctl', 'show', 'fanout-hard-stop.timer', '-p', 'NextElapseUSecRealtime', '--value')
    if (when <= datetime.now(UTC) + timedelta(hours=1)
            or actual_timer != when.strftime('%a %Y-%m-%d %H:%M:%S UTC')
            or stdout('systemctl', 'is-active', 'fanout-hard-stop.timer') != 'active'):
        raise ValueError('source backstop missing, mismatched or too close to begin a cold copy')
    mount = mounted_storage(mount, device)
    if stdout('docker', 'ps', '-q', '--filter', 'label=com.docker.compose.project=' + PROJECT):
        raise ValueError('sealed Compose project must remain stopped')
    check_seal(RUN)
    sources = dict(run=RUN, input=INPUT, clickhouse=docker_volume('clickhouse-data'), minio=docker_volume('minio-data'))
    check_space(sources.values(), mount)
    complete = mount / 'web10-dau-prepared'
    stage = mount / 'web10-dau-prepared.incomplete'
    if os.path.lexists(complete):
        raise FileExistsError('refusing to overwrite a sealed export')
    stage.mkdir(mode=0o700)
    proofs = {label: verified_copy(path, stage / label) for label, path in sources.items()}
    if stdout('git', '-C', str(SEALED_REPO), 'rev-parse', 'HEAD') != SEALED_REVISION:
        raise ValueError('wrong sealed research source')
    bundle = stage / 'sealed-source.bundle'
    run('git', '-C', str(SEALED_REPO), 'bundle', 'create', str(bundle), 'HEAD')
    check_seal(stage / 'run')
    docker_volume('clickhouse-data')
    docker_volume('minio-data')
    save(stage / 'manifest.json', dict(format=FORMAT, snapshot=SNAPSHOT, source_host=host, seal=SEAL,
        revision=SEALED_REVISION, source_bundle_sha256=digest(bundle), trees=proofs))
    # Flush file data before exposing the completed package, not just its marker.
    run('sync', '-f', str(stage))
    stage.rename(complete)
    durable_directory(mount)
    print(digest(complete / 'manifest.json'), flush=True)


def verify(package, expected):
    manifest = package / 'manifest.json'
    if digest(manifest) != expected:
        raise ValueError('export manifest does not match the off-host digest')
    value = read(manifest)
    if (value['format'], value['snapshot'], value['seal'], value['revision']) != (FORMAT, SNAPSHOT, SEAL, SEALED_REVISION):
        raise ValueError('unexpected portable-store format or source identity')
    if set(value['trees']) != set(TREES):
        raise ValueError('portable export is missing a required tree')
    for tree, original in value['trees'].items():
        path = package / tree
        if path.is_symlink() or inventory(path) != original:
            raise ValueError('portable tree mismatch: ' + tree)
    if digest(package / 'sealed-source.bundle') != value['source_bundle_sha256']:
        raise ValueError('source bundle mismatch')
    check_seal(package / 'run')
    return value


def overlay_for(work, overlay):
    def replace(path):
        for old, new in ((str(INPUT), work / 'input'), (str(RUN), work / 'run')):
            if path == old or path.startswith(old + '/') or path.startswith(old + ':'):
                return str(new) + path[len(old):]
        return path

    for service in overlay['services'].values():
        if 'volumes' in service:
            service['volumes'] = [({**mount, 'source': replace(mount['source'])} if mount['type'] == 'bind' else mount)
                if isinstance(mount, dict) else replace(mount) for mount in service['volumes']]
    overlay['volumes'] = {name + '-data': dict(driver='local',
        driver_opts={'type': 'none', 'o': 'bind', 'device': str(work / name)}) for name in ('clickhouse', 'minio')}
    return overlay


def materialize(package, expected, work, mount, device):
    package, work = package.resolve(strict=True), work.resolve()
    if package == work or package in work.parents or work in package.parents:
        raise ValueError('working copy must be separate from its sealed export')
    mount = mounted_storage(mount, device)
    if mount not in work.parents or work.parent.stat().st_dev != mount.stat().st_dev:
        raise ValueError('working copy must be on the named external filesystem')
    for words in [('ps', '-aq'), ('volume', 'ls', '-q'), ('network', 'ls', '-q')]:
        if stdout('docker', *words, '--filter', 'label=com.docker.compose.project=' + PROJECT):
            raise ValueError('destination Docker project already exists; no volume adoption')
    value = verify(package, expected)
    check_space([package / label for label in TREES], mount)
    work.mkdir(mode=0o700)
    for label in TREES:
        verified_copy(package / label, work / label, expected=value['trees'][label])
    state = work / 'run'
    for name, old, new in [('input', INPUT, '../input'),
            ('metadata', RUN / 'cells/infra-dau-parquet/metadata', 'cells/infra-dau-parquet/metadata'),
            ('metadata-parity', RUN / 'cells/infra-dau-parquet/metadata-parity', 'cells/infra-dau-parquet/metadata-parity')]:
        link = state / name
        if not link.is_symlink() or link.readlink() != old:
            raise ValueError('unexpected original state link: ' + name)
        link.unlink()
        link.symlink_to(new, target_is_directory=True)
    previous = read(state / 'restore.json')
    if previous['project'] != PROJECT or previous['overlay'] != str(RUN / 'restore.overlay.json'):
        raise ValueError('unexpected source Compose manifest')
    compose = state / 'portable.overlay.json'
    save(compose, overlay_for(work, read(state / 'restore.overlay.json')))
    (state / 'restore.json').rename(state / 'restore.snapshot-source.json')
    save(state / 'restore.json', dict(previous, overlay=str(compose)))
    save(work / 'portable-work.json', dict(status='NATIVE_REVALIDATION_REQUIRED',
        export_sha256=expected, source_snapshot=SNAPSHOT, compose_overlay=str(compose), state_root=str(state)))
    print(work / 'portable-work.json')


def lease_root(state):
    import arm_f_cloud as cloud

    private = Path(read(state)['root'])
    lease = read(private / 'lease.json')
    cloud.validate(lease)
    if lease.get('costfn_task_id') != cloud.DAU_EXPORT_TASK or lease.get('cancelled'):
        raise ValueError('separate live transfer lease required')
    return private, lease


def boot(state):
    import arm_f_cloud as cloud

    if not state.exists():
        cloud.initialize(state=state, task_id=cloud.DAU_EXPORT_TASK, dau_overnight=True)
    private, lease = lease_root(state)
    if not lease.get('droplet_id'):
        cloud.create(private / 'lease.json', snapshot=SNAPSHOT)
    if not (private / 'host.json').exists():
        for attempt in range(5):
            try:
                cloud.bind_ready_host(private / 'lease.json', seconds=120)
                break
            except TimeoutError:
                if attempt == 4:
                    raise
    print(json.dumps(read(private / 'host.json')))


def export(state, mount, device):
    import arm_f_cloud as cloud

    private, lease = lease_root(state)
    cloud.account(lease)
    row = cloud.api('compute', 'droplet', 'get', str(lease['droplet_id']))[0]
    if not cloud.owned(row, lease) or str(row['image']['id']) != SNAPSHOT or row['status'] != 'active':
        raise ValueError('provider identity does not match the sealed export lease')
    pinned = read(private / 'host.json')
    if pinned['id'] != lease['droplet_id']:
        raise ValueError('host binding differs from export lease')
    ssh = ['ssh', '-T', '-F', '/dev/null', '-o', 'ClearAllForwardings=yes',
        '-o', 'ConnectTimeout=10', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o',
        'UserKnownHostsFile=' + str(private / 'known_hosts'), '-o', 'IdentitiesOnly=yes',
        '-i', str(private / 'client-key'), 'root@' + pinned['ip']]
    marker = private / 'portable-export.json'
    if marker.exists():
        raise FileExistsError('export already receipted; validate that export instead')
    command = shlex.join(['python3', '-', 'pack', '--mount', str(mount), '--device', str(device),
        '--host-id', str(lease['droplet_id']), '--deadline', str(lease['deadline'])])
    try:
        result = run(*ssh, command, input=Path(__file__).read_bytes(), stdout=subprocess.PIPE,
            timeout=1800).stdout.decode().strip()
        observed = 'pack acknowledgement'
    except subprocess.TimeoutExpired:
        # A remote cold copy can finish while the controller's SSH channel
        # remains open. Refuse partial work; only the flushed, atomically
        # renamed export can recover its off-host receipt.
        program = '''from pathlib import Path
import sys,json,hashlib
root=Path(sys.argv[1])
if (root/'web10-dau-prepared.incomplete').exists():
    raise SystemExit('export is still incomplete')
raw=(root/'web10-dau-prepared'/'manifest.json').read_bytes()
j=json.loads(raw)
if [j['format'],j['snapshot'],j['source_host'],j['seal']]!=json.loads(sys.argv[2]):
    raise SystemExit('committed export identity mismatch')
print(hashlib.sha256(raw).hexdigest())
'''
        committed = shlex.join(['python3', '-c', program, str(mount),
            json.dumps([FORMAT, SNAPSHOT, lease['droplet_id'], SEAL])])
        result = run(*ssh, committed, capture_output=True, text=True, timeout=30).stdout.strip()
        observed = 'committed export readback after controller timeout'
    if len(result) != 64 or any(c not in '0123456789abcdef' for c in result):
        raise ValueError('source did not return a portable export digest')
    save(marker, dict(manifest_sha256=result, mount=str(mount), host=lease['droplet_id'], snapshot=SNAPSHOT,
        observation=observed))
    print(marker)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='action', required=True)
    for action in ('boot', 'export'):
        piece = sub.add_parser(action)
        piece.add_argument('--state', type=Path, required=True)
        if action == 'export':
            piece.add_argument('--mount', type=Path, required=True)
            piece.add_argument('--device', type=Path, required=True)
    for action in ('verify', 'materialize'):
        piece = sub.add_parser(action)
        piece.add_argument('package', type=Path)
        piece.add_argument('--sha256', required=True)
        if action == 'materialize':
            piece.add_argument('--work', type=Path, required=True)
            piece.add_argument('--mount', type=Path, required=True)
            piece.add_argument('--device', type=Path, required=True)
    piece = sub.add_parser('pack')
    piece.add_argument('--mount', type=Path, required=True)
    piece.add_argument('--device', type=Path, required=True)
    piece.add_argument('--host-id', type=int, required=True)
    piece.add_argument('--deadline', type=int, required=True)
    args = parser.parse_args()
    os.umask(0o077)
    if args.action == 'boot':
        boot(args.state)
    elif args.action == 'export':
        export(args.state, args.mount, args.device)
    elif args.action == 'verify':
        verify(args.package, args.sha256)
        print('Verified portable data and sealed oracle files; no native test run.')
    elif args.action == 'materialize':
        materialize(args.package, args.sha256, args.work, args.mount, args.device)
    else:
        pack(args.mount, args.device, args.host_id, args.deadline)


if __name__ == '__main__':
    main()
