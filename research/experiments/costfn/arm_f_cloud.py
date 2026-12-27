"""One explicitly admitted Config F lease. CLI only; no import-time side effects.

Management credentials stay in doctl on the Mac. No volume operations, broad
cleanup, automatic provisioning retries, larger SKU or lease extension.
"""
import argparse
from datetime import UTC, datetime
import fcntl
import ipaddress
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import traceback
import uuid

DOCTL = '/opt/homebrew/bin/doctl'
TALLY_INTEL = 'Jacob Hoffman 2026-11-18 tally Intel32GiB640GiB at0.28571 per hour'


def task(lease):
    if not lease.get('costfn_task_id') and not lease.get('costfn_run_rules'):
        return False
    import engagement_window
    return engagement_window.task(lease)


def api(*args):
    result = subprocess.run([DOCTL, '--http-retry-max', '0', '--output', 'json', *args],
                            capture_output=True, timeout=100)
    if result.returncode:
        raise RuntimeError('DO operation failed: ' + ' '.join(args[:3]))
    return json.loads(result.stdout) if result.stdout.strip() else None


def save(path, value):
    path = Path(path)
    temporary = path.with_suffix('.tmp')
    fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w') as stream:
        json.dump(value, stream, indent=2)
        stream.flush()
        os.fsync(stream.fileno())
    temporary.replace(path)


PREPARED_DAU = '257042090'
PREPARED_DAU_TASK = 'dau-8x16-cpu-20261129'
DAU_CACHE_TASK = 'dau-form-cache-20261130'
DAU_SLOT_LEDGER_TASK = 'dau-slot-ledger-sfo3-20261130'
DAU_ATL_LEDGER_TASK = 'dau-slot-ledger-atl1-20261130'
DAU_ASYNC_LEDGER_TASK = 'dau-slot-ledger-async-atl1-20261130'
DAU_INGRESS_TASK = 'dau-ingress-ledger-atl1-20261201'
DAU_DIRECT_TASK = 'dau-direct-ingress-atl1-20261201'
DAU_STDOUT_TASK = 'dau-deferred-stdout-atl1-20261201'
DAU_LOG_WRITER_TASK = 'dau-api-log-writer-atl1-20261202'
DAU_COMPACT_TASK = 'dau-api-log-writer-16-atl1-20261202'
DAU_COMPACT_SKU = 'g5-16vcpu-32gb-80gb'
DAU_COMPACT_HOURLY = 0.58828
DAU_CAPPED_TASK = 'dau-cache-pair-32-atl1-20261202'
DAU_CAPPED_SKU = 'g5-32vcpu-64gb-80gb'
DAU_CAPPED_HOURLY = 1.16559
DAU_DIVERSE_TASK = 'dau-diverse-900-atl1-20261203'
from dau_sizing import TASK as DAU_SIZING_TASK, for_record as sizing  # noqa: E402

DAU_DIVERSE_TASKS = (DAU_DIVERSE_TASK, DAU_SIZING_TASK)
DAU_LEDGER_TASKS = (DAU_SLOT_LEDGER_TASK, DAU_ATL_LEDGER_TASK, DAU_ASYNC_LEDGER_TASK, DAU_INGRESS_TASK, DAU_DIRECT_TASK, DAU_STDOUT_TASK, DAU_LOG_WRITER_TASK, DAU_COMPACT_TASK, DAU_CAPPED_TASK, *DAU_DIVERSE_TASKS)
DAU_EXPORT_TASK = 'dau-prepared-store-export'
DAU_PORTABLE64_TASK = 'dau-portable-64-atl1'
DAU_PORTABLE64_SKU = 'g5-64vcpu-128gb-80gb'
DAU_PORTABLE64_HOURLY = 2.32022
DAU_PORTABLE64_SECONDS = 6 * 3600
# The distinct-reader task derives six times the shell work (900 oracles and
# scope extensions) before any timed window; DAU-DIVERSE-900.md admits the
# longer budget window for that task only.
DAU_DIVERSE_SECONDS = 12 * 3600


def prepared_dau(lease):
    return lease.get('costfn_task_id') in (PREPARED_DAU_TASK, DAU_CACHE_TASK, DAU_EXPORT_TASK, DAU_SLOT_LEDGER_TASK) and lease.get('snapshot_id') == PREPARED_DAU


def portable64(lease):
    return portable_replay(lease) and not memory_capped(lease)


def memory_capped(lease):
    return lease.get('costfn_task_id') in (DAU_COMPACT_TASK, DAU_CAPPED_TASK, DAU_DIVERSE_TASK)


def ram_ceiling(lease):
    """The 32-vCPU class: the provider pairs 64 GiB, the run verifies a
    kernel `mem=32G` ceiling instead."""
    return lease.get('costfn_task_id') in (DAU_CAPPED_TASK, DAU_DIVERSE_TASK)


def portable_replay(lease):
    return lease.get('costfn_task_id') in (DAU_PORTABLE64_TASK, *DAU_LEDGER_TASKS[1:]) and lease.get('portable_snapshot_id') == PREPARED_DAU


def validate(lease):
    shape = sizing(lease)
    if lease.get('dau_memory_rebalance') is not None and (
            lease.get('dau_memory_rebalance') is not True or lease.get('dau_reader_scale') is not True):
        raise ValueError('memory rebalance requires the exact scaled reader replay')
    if lease.get('dau_reader_scale') is not None and (
            lease.get('dau_reader_scale') is not True or lease.get('dau_peak_only') is not True
            or lease.get('costfn_task_id') not in DAU_DIVERSE_TASKS or not portable_replay(lease)):
        raise ValueError('reader scaling requires the exact portable peak replay')
    if lease.get('dau_peak_only') is not None and (
            lease.get('dau_peak_only') is not True or lease.get('costfn_task_id') not in DAU_DIVERSE_TASKS
            or not portable_replay(lease)):
        raise ValueError('peak-only requires the exact portable 900-reader lease')
    legacy = (lease.get('max_usd') == 2
        and lease.get('deadline', 0) - lease.get('created_epoch', 0) == 14400)
    if task(lease):
        import engagement_window as window
        window_ok = window.valid(lease, lease.get('deadline', 0) - lease.get('created_epoch', 0), cloud=True)
    elif lease.get('layout_clock_directive'):
        import engagement_window as window
        window_ok = window.enabled(lease) and window.valid(lease,
            lease.get('deadline', 0) - lease.get('created_epoch', 0), cloud=True)
    else:
        window_ok = legacy
    hardware = (lease.get('size') == 's-8vcpu-32gb-amd' and lease.get('hourly_usd') == .25) or (
        lease.get('size') == 's-8vcpu-32gb-640gb-intel' and lease.get('hourly_usd') == .28571
        and lease.get('hardware_directive') == TALLY_INTEL and lease.get('tally_wiring_admitted') is True)
    region = 'nyc3'
    if lease.get('dau_overnight') is True:
        hardware = (lease.get('size') == 'c-32' and lease.get('hourly_usd') == 1
            and lease.get('max_usd') == 25 and task(lease)
            and (lease.get('snapshot_id') == '255003176' or prepared_dau(lease)))
        region = 'sfo3' if lease.get('costfn_task_id') == DAU_SLOT_LEDGER_TASK else 'nyc1'
    if lease.get('costfn_task_id') == DAU_SLOT_LEDGER_TASK and not (lease.get('dau_overnight') is True and prepared_dau(lease)):
        raise ValueError('slot ledger requires the exact SFO3 c-32 snapshot replay')
    if portable_replay(lease):
        sku, hourly = {DAU_COMPACT_TASK: (DAU_COMPACT_SKU, DAU_COMPACT_HOURLY),
            DAU_CAPPED_TASK: (DAU_CAPPED_SKU, DAU_CAPPED_HOURLY),
            DAU_DIVERSE_TASK: (DAU_CAPPED_SKU, DAU_CAPPED_HOURLY)}.get(lease['costfn_task_id'], (DAU_PORTABLE64_SKU, DAU_PORTABLE64_HOURLY))
        budget = DAU_DIVERSE_SECONDS if lease['costfn_task_id'] == DAU_DIVERSE_TASK else DAU_PORTABLE64_SECONDS
        if shape is not None:
            sku, hourly = shape.slug, shape.hourly
            if lease.get('dau_memory_rebalance') is not True or lease.get('dau_reader_scale') is not True:
                raise ValueError('sizing requires explicit scaled reader and memory admissions')
        hardware = (lease.get('size') == sku and lease.get('hourly_usd') == hourly
            and lease.get('max_usd') == 25 and task(lease)
            and lease.get('budget_deadline') == lease['created_epoch'] + budget)
        region = 'atl1'
    if (not re.fullmatch(r'web10-fanout-f-[a-f0-9]{12}', lease.get('name', ''))
            or lease.get('tag') != lease['name'] or lease.get('configuration') != 'F'
            or lease.get('region') != region or not hardware
            or not window_ok
            or not lease.get('account_uuid')):
        raise ValueError('exact owned Config F host and backstop required')
    if lease.get('ssh_source_cidr'):
        source = ipaddress.ip_network(lease['ssh_source_cidr'], strict=True)
        if source.version != 4 or source.prefixlen != 32:
            raise ValueError('one pinned SSH source, never broad ingress')


def account(lease):
    rows = api('account', 'get')
    row = rows[0] if isinstance(rows, list) else rows
    if row.get('uuid') != lease['account_uuid']:
        raise ValueError('cloud account changed')


def owned(row, lease):
    return (row.get('name') == lease['name'] and lease['tag'] in row.get('tags', [])
            and row.get('size_slug', row.get('size', {}).get('slug')) == lease['size']
            and row.get('region', {}).get('slug') == lease['region']
            and (not lease.get('droplet_id') or row['id'] == lease['droplet_id']))


def firewall_verified(row, lease):
    if row.get('name') != lease['name'] or row.get('tags') != [lease['tag']]:
        raise ValueError('owned firewall identity differs')
    outbound = {rule['protocol']: rule for rule in row.get('outbound_rules', [])}
    for protocol in ('tcp', 'udp'):
        rule = outbound.get(protocol, {})
        if rule.get('ports') != '1-65535' or rule.get('destinations', {}).get('addresses') != ['0.0.0.0/0']:
            raise ValueError('firewall port range readback differs; ports:all can silently become port0')
    rules = row.get('inbound_rules', [])
    if len(rules) != 1 or rules[0].get('protocol') != 'tcp' or rules[0].get('ports') != '22':
        raise ValueError('only declared SSH ingress allowed')
    addresses = rules[0].get('sources', {}).get('addresses', [])
    if len(addresses) != 1 or not addresses[0].endswith('/32'):
        raise ValueError('one pinned operator source required')
    if lease.get('ssh_source_cidr') and addresses != [lease['ssh_source_cidr']]:
        raise ValueError('actual SSH source differs from the pinned gateway')


def cleanup(lease):
    lease['cancelled'] = True
    lease['cleanup_verified'] = False
    account(lease)
    for row in api('compute', 'droplet', 'list') or []:
        if row['id'] == lease.get('droplet_id') or lease['tag'] in row.get('tags', []):
            lease.pop('cleanup_absence_first_epoch', None)
            if not owned(row, lease):
                # LIST can briefly omit metadata during provisioning/deletion.
                # Only our exact recorded ID may get a second, full GET check;
                # every original ownership predicate must still match.
                if row['id'] != lease.get('droplet_id'):
                    raise ValueError('droplet ownership mismatch; no broad cleanup')
                exact = api('compute', 'droplet', 'get', str(row['id']))
                exact = exact[0] if isinstance(exact, list) else exact
                if not owned(exact, lease):
                    raise ValueError('droplet ownership mismatch on exact readback; no cleanup')
            api('compute', 'droplet', 'delete', str(row['id']), '--force')
    if any(row['id'] == lease.get('droplet_id') or lease['tag'] in row.get('tags', [])
           for row in api('compute', 'droplet', 'list') or []):
        lease.pop('cleanup_absence_first_epoch', None)
        return
    for kind, id_key in (('firewall', 'firewall_id'), ('ssh-key', 'ssh_key_id')):
        for row in api('compute', kind, 'list') or []:
            if row['id'] == lease.get(id_key) or row.get('name') == lease['name']:
                if row.get('name') != lease['name'] or (kind == 'firewall' and row.get('tags') != [lease['tag']]) or (
                        kind == 'ssh-key' and row.get('fingerprint') != lease.get('key_fingerprint')):
                    raise ValueError('auxiliary ownership mismatch')
                api('compute', kind, 'delete', str(row['id']), '--force')
        if any(row['id'] == lease.get(id_key) or row.get('name') == lease['name']
               for row in api('compute', kind, 'list') or []):
            return
    if lease.get('creation_uncertain'):
        lease['cleanup_pending'] = 'uncertain creation: watchdog remains armed'
        return
    now = time.time()
    # A very early DELETE during provisioning can briefly disappear from LIST,
    # then reappear. Never unload the independent watchdog on that single read.
    first_absent = lease.setdefault('cleanup_absence_first_epoch', now)
    if now < lease['created_epoch'] + 90 or now - first_absent < 10:
        lease['cleanup_pending'] = 'provider creation/absence settling; watchdog remains armed'
        return
    lease.pop('cleanup_pending', None)
    lease.update(cleanup_verified=True, cleanup_epoch=time.time())


def tick(path, stop=False):
    path = Path(path)
    with path.with_suffix('.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        lease = json.loads(path.read_bytes())
        validate(lease)
        try:
            account(lease)
            lease.update(watchdog_seen_epoch=time.time(), watchdog_api_verified=True)
            expired_legacy = not task(lease) and time.time() >= lease['deadline']
            if stop or (not lease.get('cleanup_verified') and (lease.get('cancelled') or expired_legacy)):
                cleanup(lease)
        except Exception as error:
            lease['watchdog_error_class'] = type(error).__name__
            # This copied watchdog remains stdlib-only. api() already replaces
            # provider errors with fixed operation metadata, never response bodies.
            lease['watchdog_error_message'] = str(error)
            lease['watchdog_error_traceback'] = ''.join(traceback.format_exception(error))
            raise
        finally:
            save(path, lease)


def watchdog_program(script, lease, *, executable=None):
    """Launch outside the caller's disposable uv/venv, using stdlib only."""
    python = Path(executable or getattr(sys, '_base_executable', None) or sys.executable).resolve(strict=True)
    if any(part in ('builds-v0', 'environments-v2') or part.startswith('.tmp') for part in python.parts):
        raise ValueError('temporary interpreter cannot own the provider cleanup watchdog')
    if not python.is_file() or not os.access(python, os.X_OK):
        raise ValueError('executable durable base Python required for cleanup watchdog')
    probe = subprocess.run([str(python), '-I', '-S', '-c',
        'import argparse,datetime,fcntl,ipaddress,json,os,pathlib,plistlib,re,shutil,subprocess,sys,time,traceback,uuid;'
        'print("F_WATCHDOG_STDLIB_READY")'], capture_output=True, timeout=10)
    if probe.returncode or probe.stdout.strip() != b'F_WATCHDOG_STDLIB_READY':
        raise ValueError('durable isolated stdlib watchdog interpreter failed preflight')
    return [str(python), '-I', '-S', str(script), 'tick', '--lease', str(lease)]


def initialize(*, state=Path('.context/fanout-run.json'), scope=None, ssh_source_cidr=None, hardware_override=None,
               layout_clock=False, task_id=None, dau_overnight=False):
    state = Path(state)
    if scope not in (None, 'F_DEPLOY_REHEARSAL', 'F_GATES_ONLY'):
        raise ValueError('unknown F admission scope')
    if state.exists():
        raise FileExistsError('existing F run; no adoption/extension')
    if hardware_override not in (None, TALLY_INTEL):
        raise ValueError('explicit exact hardware substitution approval required')
    if dau_overnight and (not task_id or scope or hardware_override or layout_clock):
        raise ValueError('DAU requires its own named admitted task')
    rows = api('account', 'get')
    account_row = rows[0] if isinstance(rows, list) else rows
    sku = 'c-32' if dau_overnight else 's-8vcpu-32gb-640gb-intel' if hardware_override else 's-8vcpu-32gb-amd'
    shape = next(row for row in api('compute', 'size', 'list') if row['slug'] == sku)
    regions = shape.get('regions')
    if regions is None:
        regions = [r['slug'] for r in api('compute','region','list') if r.get('available') and sku in r.get('sizes',[])]
    region = ('sfo3' if task_id == DAU_SLOT_LEDGER_TASK else 'nyc1') if dau_overnight else 'nyc3'
    memory, vcpus, price = (65536, 32, 1) if dau_overnight else (32768, 8, .28571 if hardware_override else .25)
    if (shape['memory'] != memory or shape['vcpus'] != vcpus or shape['disk'] < 400
            or shape['price_hourly'] != price
            or (hardware_override and shape['disk'] != 640) or not shape['available'] or region not in regions):
        raise ValueError('approved exact SKU unavailable; no replacement')
    if api('compute', 'droplet', 'list'):
        raise ValueError('another host exists; isolation preflight required')
    name = 'web10-fanout-f-' + uuid.uuid4().hex[:12]
    root = Path.home() / '.local/state/web10-research' / name
    root.mkdir(mode=0o700)
    created = int(time.time())
    lease = dict(name=name, tag=name, configuration='F', size=shape['slug'], region=region,
                 account_uuid=account_row['uuid'], max_usd=2, hourly_usd=shape['price_hourly'], created_epoch=created,
                  deadline=created + 14400, approved_by='Jacob', cancelled=False,
                    cleanup_model='agent-supervised-self-kill', guardian_required=False)
    if dau_overnight:
        from engagement_modern import DIRECTIVE, ENGINE
        snapshot_id = PREPARED_DAU if task_id in (PREPARED_DAU_TASK, DAU_CACHE_TASK, DAU_EXPORT_TASK, DAU_SLOT_LEDGER_TASK) else '255003176'
        lease.update(dau_overnight=True, max_usd=25, snapshot_id=snapshot_id,
            engagement_engine=ENGINE, engagement_directive=DIRECTIVE)
    if hardware_override:
        lease.update(hardware_directive=hardware_override,tally_wiring_admitted=True)
    if layout_clock:
        import engagement_window as window
        lease.update(layout_clock_directive=window.DIRECTIVE, composition_admitted=True, row_model_admitted=True,
             max_usd=window.PROGRAMME_USD, deadline=created + window.SECONDS)
    if task_id is not None:
        import engagement_window as window
        lease.update(costfn_task_id=task_id, costfn_run_rules=window.TASK_RULES,
            deadline=created + window.SECONDS)
    if scope:
        lease['scope'] = scope
    if ssh_source_cidr:
        lease['ssh_source_cidr'] = ssh_source_cidr
    validate(lease)
    path = root / 'lease.json'
    save(path, lease)
    save(state, dict(root=str(root), lease=str(path), **({'scope': scope} if scope else {})))
    print(json.dumps({'state_root': str(root), 'deadline_utc': datetime.fromtimestamp(lease['deadline'], UTC).isoformat(),
                      'cleanup_model': lease['cleanup_model'], 'watchdog_loaded': False}))


def create(path, *, snapshot=None):
    path = Path(path)
    root = path.parent
    with path.with_suffix('.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        lease = json.loads(path.read_bytes())
        validate(lease)
        account(lease)
        image = 'ubuntu-24-04-x64'
        if lease.get('dau_overnight') is True and str(snapshot) != lease['snapshot_id']:
            raise ValueError('DAU must boot from the exact retained source image to export its fixture')
        if snapshot is not None:
            from engagement_modern import DIRECTIVE, ENGINE
            allowed = PREPARED_DAU if prepared_dau(lease) else '255003176'
            source_host = '624558088' if prepared_dau(lease) else '620121703'
            if (str(snapshot) != allowed or lease.get('engagement_engine') != ENGINE
                    or lease.get('engagement_directive') != DIRECTIVE):
                raise ValueError('only the explicitly admitted retained engagement snapshot may be restored')
            saved = api('compute', 'snapshot', 'get', str(snapshot))
            saved = saved[0] if isinstance(saved, list) else saved
            if (str(saved.get('id')) != str(snapshot) or saved.get('resource_type') != 'droplet'
                    or str(saved.get('resource_id')) != source_host or lease['region'] not in saved.get('regions', [])
                    or saved.get('min_disk_size', 1000) > 400):
                raise ValueError('retained snapshot identity/region/shape changed')
            image = str(snapshot)
            lease['restored_snapshot_id'] = image
        if (lease.get('cancelled') or lease.get('droplet_id') or lease.get('creation_uncertain')
                or (not task(lease) and time.time() >= lease['deadline'] - 1800)):
            raise ValueError('closed/existing admission; no creation')
        if api('compute', 'droplet', 'list'):
            raise ValueError('another host exists')
        for name in ('client-key', 'host-key'):
            subprocess.run(['ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-f', str(root / name)], check=True, capture_output=True)
        public = (root / 'client-key.pub').read_text().strip()
        row = api('compute', 'ssh-key', 'create', lease['name'], '--public-key', public)
        row = row[0] if isinstance(row, list) else row
        lease.update(ssh_key_id=row['id'], key_fingerprint=row['fingerprint'])
        save(path, lease)
        source = lease.get('ssh_source_cidr')
        if not source:
            address = json.loads(subprocess.check_output(['curl', '-fsS', '--max-time', '10', 'https://api.ipify.org?format=json']))['ip']
            source = str(ipaddress.IPv4Address(address)) + '/32'
            lease['ssh_source_cidr'] = source
            save(path, lease)
        api('compute', 'tag', 'create', lease['tag'])
        row = api('compute', 'firewall', 'create', '--name', lease['name'], '--tag-names', lease['tag'],
            '--inbound-rules', 'protocol:tcp,ports:22,address:' + source,
            '--outbound-rules', 'protocol:tcp,ports:1-65535,address:0.0.0.0/0 protocol:udp,ports:1-65535,address:0.0.0.0/0 protocol:icmp,address:0.0.0.0/0')
        row = row[0] if isinstance(row, list) else row
        lease['firewall_id'] = row['id']
        save(path, lease)
        checked = api('compute', 'firewall', 'get', str(row['id']))
        firewall_verified(checked[0] if isinstance(checked, list) else checked, lease)
        halt = datetime.fromtimestamp(lease['deadline'] - (0 if task(lease) else 120), UTC).strftime('%Y-%m-%d %H:%M:%S UTC')
        cloud = {'ssh_deletekeys': False, 'ssh_genkeytypes': [], 'ssh_pwauth': False, 'disable_root': False,
            'ssh_keys': {'ed25519_private': (root / 'host-key').read_text(),
                         'ed25519_public': (root / 'host-key.pub').read_text().strip()},
            'users': [{'name': 'root', 'lock_passwd': True, 'ssh_authorized_keys': [public]}],
             'packages': ['docker.io', 'docker-compose-v2', 'python3-venv', 'git'],
             'runcmd': [['systemctl', 'enable', '--now', 'docker'],
                        # This disposable four-hour benchmark must not be
                        # restarted mid-cell by unattended OS maintenance.
                        ['systemctl', 'stop', 'apt-daily.timer', 'apt-daily-upgrade.timer'],
                        ['systemctl', 'mask', '--runtime', 'apt-daily.service', 'apt-daily-upgrade.service'],
                         ['systemd-run', '--unit=fanout-hard-stop', '--on-calendar=' + halt, '/sbin/poweroff']]}
        if lease.get('dau_overnight') is True:
            cloud['packages'].append('fio')
        if prepared_dau(lease):
            # The prepared image already has the same persistent timer unit.
            # Bind it to this lease instead of layering a second timer on top.
            cloud['write_files'] = [dict(path='/etc/systemd/system/fanout-hard-stop.timer', permissions='0644',
                content='[Timer]\nOnCalendar=' + halt + '\nPersistent=true\nRemainAfterElapse=no\n'
                    '\n[Install]\nWantedBy=timers.target\n')]
            cloud['runcmd'][-1:] = [
                ['install', '-d', '-m', '0700', '/root/.ssh'],
                ['bash', '-c', 'umask 077; printf "%s\\n" "$1" > /root/.ssh/authorized_keys', 'keys', public],
                ['systemctl', 'daemon-reload'], ['systemctl', 'restart', 'fanout-hard-stop.timer'],
                ['systemctl', 'restart', 'ssh']]
        cloud_path = root / 'cloud-init.yaml'
        cloud_path.write_text('#cloud-config\n' + json.dumps(cloud))
        os.chmod(cloud_path, 0o600)
        lease['creation_uncertain'] = True
        save(path, lease)
        row = api('compute', 'droplet', 'create', lease['name'], '--region', lease['region'], '--size', lease['size'],
                  '--image', image, '--ssh-keys', str(lease['ssh_key_id']), '--tag-names', lease['tag'],
                  '--user-data-file', str(cloud_path))
        row = row[0] if isinstance(row, list) else row
        lease.update(droplet_id=row['id'], creation_uncertain=False)
        save(path, lease)
        print(json.dumps({'droplet_id': row['id'], 'deadline_utc': datetime.fromtimestamp(lease['deadline'], UTC).isoformat()}))


def bind_ready_host(path, *, seconds=120):
    """Observe one already-created owned host; never provision, adopt or renew.

    DigitalOcean can return networks={} while a fresh droplet is provisioning.
    Wait for active + one public IPv4, then pin the preinstalled host key. An
    incomplete response is readiness evidence, not a KeyError or a new lease.
    """
    path = Path(path)
    root = path.parent
    if type(seconds) is not int or not 1 <= seconds <= 120:
        raise ValueError('bounded host-readiness wait required')
    if (root / 'host.json').exists() or (root / 'known_hosts').exists():
        raise ValueError('host binding already exists; no adoption or overwrite')
    started = time.monotonic()
    while time.monotonic() - started < seconds:
        lease = json.loads(path.read_bytes())
        validate(lease)
        if (lease.get('cancelled') or lease.get('cleanup_verified') or not lease.get('droplet_id')
                or (not task(lease) and time.time() >= lease['deadline'] - 300)):
            raise ValueError('closed/unguarded host-readiness admission')
        rows = api('compute', 'droplet', 'get', str(lease['droplet_id']))
        row = rows[0] if isinstance(rows, list) else rows
        if not owned(row, lease):
            raise ValueError('host-readiness ownership mismatch')
        addresses = [value['ip_address'] for value in (row.get('networks') or {}).get('v4', [])
                     if value.get('type') == 'public' and value.get('ip_address')]
        if row.get('status') == 'active' and len(addresses) == 1:
            address = str(ipaddress.IPv4Address(addresses[0]))
            public_key = (root / 'host-key.pub').read_text().strip()
            if not public_key.startswith('ssh-ed25519 ') or '\n' in public_key:
                raise ValueError('preinstalled exact host public key required')
            fd = os.open(root / 'known_hosts', os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, 'w') as stream:
                stream.write(address + ' ' + public_key + '\n')
                stream.flush()
                os.fsync(stream.fileno())
            value = dict(id=row['id'], ip=address, bound_utc=datetime.now(UTC).isoformat())
            save(root / 'host.json', value)
            return value
        time.sleep(2)
    raise TimeoutError('owned host did not become active with one public IPv4 within bounded wait')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['init', 'create', 'tick', 'stop'])
    parser.add_argument('--lease', type=Path)
    parser.add_argument('--task-id')
    parser.add_argument('--dau-overnight', action='store_true')
    parser.add_argument('--snapshot')
    parser.add_argument('--state', type=Path, default=Path('.context/fanout-run.json'))
    args = parser.parse_args()
    if args.action == 'init':
        if not args.task_id:
            parser.error('new runs require --task-id')
        initialize(task_id=args.task_id, state=args.state, dau_overnight=args.dau_overnight)
    elif args.action == 'create':
        create(args.lease, snapshot=args.snapshot)
    else:
        tick(args.lease, args.action == 'stop')
