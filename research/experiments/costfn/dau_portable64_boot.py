"""Provision the one admitted private destination for the DAU portable trial."""
import argparse
from datetime import UTC, datetime
import ipaddress
import json
import os
from pathlib import Path
import subprocess
import time
import uuid

import arm_f_cloud as cloud
from dau_serving_bundle import SLOT_COMPARISON
from dau_sizing import ARMS
from engagement_window import TASK_RULES, SECONDS

RETAINED_VOLUME = 'bbd0d48e-ec81-11f1-a890-cef675e63d49'


def one(*args):
    rows = cloud.api(*args)
    row, = rows
    return row


def prepare(source_file, state, *, slot_comparison=False, handler_ledger=False, async_ledger=False, ingress_ledger=False,
            direct_ingress=False, defer_stdout=False, log_writer=False, compact=False, capped32=False, diverse=False,
            diverse_replay=False, reader_scale=False, memory_rebalance=False, sizing_arm=None, sizing_preflight_only=False):
    if bool(sizing_arm) != sizing_preflight_only:
        raise ValueError('a fresh sizing lease is limited to HTTP/native preflight')
    source = json.loads(source_file.read_bytes())
    cloud.validate(source)
    cloud.account(source)
    if diverse_replay and (not diverse or source.get('costfn_task_id') != cloud.DAU_DIVERSE_TASK):
        raise ValueError('peak-only replay requires the closed 900-reader predecessor')
    if reader_scale and not diverse_replay:
        raise ValueError('reader scaling requires peak-only replay')
    if memory_rebalance and (not reader_scale or source.get('dau_reader_scale') is not True):
        raise ValueError('memory rebalance requires the stopped scaled-reader predecessor')
    successor = slot_comparison or handler_ledger or async_ledger or ingress_ledger or direct_ingress or defer_stdout or log_writer or compact or capped32 or diverse or sizing_arm
    if successor:
        previous = (626985935 if memory_rebalance else 626237680 if reader_scale else 625965033 if diverse_replay else 625731343 if diverse else 625625746 if capped32 else 625601882 if compact else 625380910 if log_writer else 625242667 if defer_stdout else 625223141 if direct_ingress else 625114403 if ingress_ledger
            else 625037518 if async_ledger else 624860780 if handler_ledger else 624785188)
        if sizing_arm == '500k':
            predecessor = source.get('droplet_id') == 627423160 and source.get('dau_memory_rebalance') is True
        elif sizing_arm == '1m':
            predecessor = source.get('costfn_task_id') == cloud.DAU_SIZING_TASK and source.get('dau_sizing_arm') == '500k'
        else:
            predecessor = source.get('droplet_id') == previous
        if not (cloud.portable_replay(source) and predecessor and source.get('cleanup_verified')):
            raise ValueError('closed Atlanta predecessor required for the slot comparison')
        volume = one('compute', 'volume', 'get', RETAINED_VOLUME)
        if (volume['id'], volume['name'], volume['region']['slug'], volume['size_gigabytes']) != (
                RETAINED_VOLUME, 'web10-dau64-dest-20261130', 'atl1', 400) or volume.get('droplet_ids'):
            raise ValueError('exact detached Atlanta volume required')
    elif source['costfn_task_id'] != cloud.DAU_EXPORT_TASK or not source.get('droplet_id'):
        raise ValueError('the exact disposable transfer source must be booked first')
    rows = cloud.api('compute', 'droplet', 'list') or []
    if any(successor or not cloud.owned(row, source) for row in rows):
        raise ValueError('unexpected existing droplet; refusing to start another trial')
    sizes = cloud.api('compute', 'size', 'list')
    sku = ARMS[sizing_arm].slug if sizing_arm else cloud.DAU_CAPPED_SKU if (capped32 or diverse) else cloud.DAU_COMPACT_SKU if compact else cloud.DAU_PORTABLE64_SKU
    spec = {cloud.DAU_CAPPED_SKU: (32, 65536, 80, cloud.DAU_CAPPED_HOURLY),
        cloud.DAU_COMPACT_SKU: (16, 32768, 80, cloud.DAU_COMPACT_HOURLY)}.get(sku, (64, 131072, 80, cloud.DAU_PORTABLE64_HOURLY))
    if sizing_arm:
        spec = ARMS[sizing_arm].provider_spec
    shape, = [item for item in sizes if item['slug'] == sku]
    if (shape['vcpus'], shape['memory'], shape['disk'], shape['price_hourly']) != spec or (
            not shape['available'] or 'atl1' not in shape['regions']):
        raise ValueError('admitted Atlanta SKU differs from the provider offer')
    name = 'web10-fanout-f-' + uuid.uuid4().hex[:12]
    private = Path.home() / '.local/state/web10-research' / name
    private.mkdir(mode=0o700)
    start = int(time.time())
    budget = cloud.DAU_DIVERSE_SECONDS if diverse else cloud.DAU_PORTABLE64_SECONDS
    lease = dict(name=name, tag=name, configuration='F', size=shape['slug'], region='atl1',
        account_uuid=source['account_uuid'], max_usd=25, hourly_usd=shape['price_hourly'], created_epoch=start,
        deadline=start + SECONDS, budget_deadline=start + budget,
        costfn_task_id=cloud.DAU_PORTABLE64_TASK, costfn_run_rules=TASK_RULES, portable_snapshot_id=cloud.PREPARED_DAU,
        approved_by='Jacob', cancelled=False, cleanup_model='agent-supervised-self-kill', guardian_required=False,
        ssh_source_cidr=source['ssh_source_cidr'])
    if slot_comparison:
        lease['slot_comparison'] = SLOT_COMPARISON
    if handler_ledger:
        lease['costfn_task_id'] = cloud.DAU_ATL_LEDGER_TASK
    if async_ledger:
        lease['costfn_task_id'] = cloud.DAU_ASYNC_LEDGER_TASK
    if ingress_ledger:
        lease['costfn_task_id'] = cloud.DAU_INGRESS_TASK
    if direct_ingress:
        lease['costfn_task_id'] = cloud.DAU_DIRECT_TASK
    if defer_stdout:
        lease['costfn_task_id'] = cloud.DAU_STDOUT_TASK
    if log_writer:
        lease['costfn_task_id'] = cloud.DAU_LOG_WRITER_TASK
    if compact:
        lease['costfn_task_id'] = cloud.DAU_COMPACT_TASK
    if capped32:
        lease['costfn_task_id'] = cloud.DAU_CAPPED_TASK
        lease['cache_arm'] = 'on'
    if diverse:
        lease['costfn_task_id'] = cloud.DAU_DIVERSE_TASK
    if diverse_replay:
        from dau_slot_portable import MANIFEST

        lease.update(dau_peak_only=True, export_sha256=MANIFEST)
    if reader_scale:
        lease['dau_reader_scale'] = True
    if memory_rebalance:
        address = subprocess.check_output(['curl', '-4fsS', '--max-time', '10',
            'https://checkip.amazonaws.com'], text=True).strip()
        lease.update(dau_memory_rebalance=True, ssh_source_cidr=str(ipaddress.IPv4Address(address)) + '/32')
    if sizing_arm:
        from dau_slot_portable import MANIFEST

        address = subprocess.check_output(['curl', '-4fsS', '--max-time', '10',
            'https://checkip.amazonaws.com'], text=True).strip()
        lease.update(costfn_task_id=cloud.DAU_SIZING_TASK, dau_sizing_arm=sizing_arm,
            dau_sizing_preflight_only=True,
            dau_peak_only=True, dau_reader_scale=True, dau_memory_rebalance=True, export_sha256=MANIFEST,
            ssh_source_cidr=str(ipaddress.IPv4Address(address)) + '/32')
    cloud.validate(lease)
    cloud.save(private / 'lease.json', lease)
    cloud.save(state, dict(root=str(private), lease=str(private / 'lease.json')))
    return private, lease


def create(private, lease):
    if lease.get('creation_uncertain') or lease.get('droplet_id') or lease.get('ssh_key_id'):
        raise ValueError('partial/already-bound destination; reconcile before creating')
    for name in ('client-key', 'host-key'):
        subprocess.run(['ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-f', str(private / name)], check=True)
    public = (private / 'client-key.pub').read_text().strip()
    key = one('compute', 'ssh-key', 'create', lease['name'], '--public-key', public)
    lease.update(ssh_key_id=key['id'], key_fingerprint=key['fingerprint'])
    cloud.save(private / 'lease.json', lease)
    cloud.api('compute', 'tag', 'create', lease['tag'])
    firewall = one('compute', 'firewall', 'create', '--name', lease['name'], '--tag-names', lease['tag'],
        '--inbound-rules', 'protocol:tcp,ports:22,address:' + lease['ssh_source_cidr'],
        '--outbound-rules', 'protocol:tcp,ports:1-65535,address:0.0.0.0/0 protocol:udp,ports:1-65535,address:0.0.0.0/0 protocol:icmp,address:0.0.0.0/0')
    lease['firewall_id'] = firewall['id']
    cloud.save(private / 'lease.json', lease)
    cloud.firewall_verified(one('compute', 'firewall', 'get', firewall['id']), lease)
    halt = datetime.fromtimestamp(lease['budget_deadline'], UTC).strftime('%Y-%m-%d %H:%M:%S UTC')
    host_private = (private / 'host-key').read_text()
    host_public = (private / 'host-key.pub').read_text()
    config = dict(ssh_deletekeys=False, ssh_genkeytypes=['ed25519'], ssh_pwauth=False, disable_root=False,
        ssh_keys=dict(ed25519_private=host_private, ed25519_public=host_public.strip()),
        users=[dict(name='root', lock_passwd=True, ssh_authorized_keys=[public])],
        write_files=[
            dict(path='/etc/ssh/ssh_host_ed25519_key', permissions='0600', content=host_private),
            dict(path='/etc/ssh/ssh_host_ed25519_key.pub', permissions='0644', content=host_public),
            dict(path='/etc/systemd/system/fanout-hard-stop.service', permissions='0644',
                content='[Service]\nType=oneshot\nExecStart=/sbin/poweroff\n'),
            dict(path='/etc/systemd/system/fanout-hard-stop.timer', permissions='0644',
                content='[Timer]\nOnCalendar=' + halt + '\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n')],
        packages=['openssh-server', 'docker.io', 'docker-compose-v2', 'git', 'rsync', 'python3-venv', 'fio'],
        runcmd=[['systemctl', 'daemon-reload'], ['systemctl', 'enable', '--now', 'fanout-hard-stop.timer'],
            ['/usr/sbin/sshd', '-t'], ['systemctl', 'restart', 'ssh'], ['systemctl', 'enable', '--now', 'docker']])
    path = private / 'cloud-init.yaml'
    path.write_text('#cloud-config\n' + json.dumps(config))
    path.chmod(0o600)
    lease['creation_uncertain'] = True
    cloud.save(private / 'lease.json', lease)
    row = one('compute', 'droplet', 'create', lease['name'], '--region', 'atl1', '--size', lease['size'],
        '--image', 'ubuntu-24-04-x64', '--ssh-keys', str(lease['ssh_key_id']), '--tag-names', lease['tag'],
        '--user-data-file', str(path))
    lease.update(droplet_id=row['id'], creation_uncertain=False)
    cloud.save(private / 'lease.json', lease)
    print(json.dumps(dict(id=row['id'], budget_deadline_utc=halt)), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-lease', type=Path, required=True)
    parser.add_argument('--state', type=Path, required=True)
    parser.add_argument('--slot-comparison', action='store_true')
    parser.add_argument('--handler-ledger', action='store_true')
    parser.add_argument('--async-ledger', action='store_true')
    parser.add_argument('--ingress-ledger', action='store_true')
    parser.add_argument('--direct-ingress', action='store_true')
    parser.add_argument('--defer-stdout', action='store_true')
    parser.add_argument('--log-writer', action='store_true')
    parser.add_argument('--compact', action='store_true')
    parser.add_argument('--capped32', action='store_true')
    parser.add_argument('--diverse', action='store_true')
    parser.add_argument('--diverse-replay', action='store_true')
    parser.add_argument('--reader-scale', action='store_true')
    parser.add_argument('--memory-rebalance', action='store_true')
    parser.add_argument('--sizing-arm', choices=tuple(ARMS))
    parser.add_argument('--sizing-preflight-only', action='store_true')
    args = parser.parse_args()
    if bool(args.sizing_arm) != args.sizing_preflight_only:
        from dau_sizing import PAUSED

        parser.error(PAUSED)
    if args.memory_rebalance:
        args.reader_scale = True
    if args.reader_scale:
        args.diverse_replay = True
    if args.diverse_replay:
        args.diverse = True
    if sum((args.slot_comparison, args.handler_ledger, args.async_ledger, args.ingress_ledger, args.direct_ingress, args.defer_stdout, args.log_writer, args.compact, args.capped32, args.diverse, bool(args.sizing_arm))) > 1:
        parser.error('choose one experiment')
    os.umask(0o077)
    if args.state.exists():
        private = Path(json.loads(args.state.read_bytes())['root'])
        lease = json.loads((private / 'lease.json').read_bytes())
    else:
        private, lease = prepare(args.source_lease, args.state, slot_comparison=args.slot_comparison,
            handler_ledger=args.handler_ledger, async_ledger=args.async_ledger, ingress_ledger=args.ingress_ledger,
            direct_ingress=args.direct_ingress, defer_stdout=args.defer_stdout, log_writer=args.log_writer, compact=args.compact,
            capped32=args.capped32, diverse=args.diverse, diverse_replay=args.diverse_replay,
            reader_scale=args.reader_scale, memory_rebalance=args.memory_rebalance, sizing_arm=args.sizing_arm,
            sizing_preflight_only=args.sizing_preflight_only)
    from dau_sizing import require_preflight_only

    require_preflight_only(lease, args.sizing_preflight_only)
    cloud.validate(lease)
    cloud.account(lease)
    if not cloud.portable_replay(lease) or lease.get('cancelled'):
        raise ValueError('live portable 64-vCPU lease required')
    if bool(lease.get('slot_comparison')) != args.slot_comparison:
        raise ValueError('stored lease does not match the requested experiment')
    if (lease.get('costfn_task_id') == cloud.DAU_ATL_LEDGER_TASK) != args.handler_ledger:
        raise ValueError('stored lease does not match the requested handler-ledger experiment')
    if (lease.get('costfn_task_id') == cloud.DAU_ASYNC_LEDGER_TASK) != args.async_ledger:
        raise ValueError('stored lease does not match the requested asynchronous experiment')
    if (lease.get('costfn_task_id') == cloud.DAU_INGRESS_TASK) != args.ingress_ledger:
        raise ValueError('stored lease does not match the requested ingress experiment')
    if (lease.get('costfn_task_id') == cloud.DAU_DIRECT_TASK) != args.direct_ingress:
        raise ValueError('stored lease does not match the requested direct-ingress experiment')
    if (lease.get('costfn_task_id') == cloud.DAU_STDOUT_TASK) != args.defer_stdout:
        raise ValueError('stored lease does not match the requested stdout experiment')
    if (lease.get('costfn_task_id') == cloud.DAU_LOG_WRITER_TASK) != args.log_writer:
        raise ValueError('stored lease does not match the requested API log writer experiment')
    if (lease.get('costfn_task_id') == cloud.DAU_COMPACT_TASK) != args.compact:
        raise ValueError('stored lease does not match the requested compact experiment')
    if (lease.get('costfn_task_id') == cloud.DAU_CAPPED_TASK) != args.capped32:
        raise ValueError('stored lease does not match the requested cache pair')
    if (lease.get('costfn_task_id') == cloud.DAU_DIVERSE_TASK) != args.diverse:
        raise ValueError('stored lease does not match the requested distinct-reader experiment')
    if lease.get('dau_sizing_arm') != args.sizing_arm:
        raise ValueError('stored lease does not match the named sizing arm')
    if bool(lease.get('dau_peak_only')) != (args.diverse_replay or bool(args.sizing_arm)):
        raise ValueError('stored lease does not match peak-only replay')
    if bool(lease.get('dau_reader_scale')) != (args.reader_scale or bool(args.sizing_arm)):
        raise ValueError('stored lease does not match reader scaling')
    if bool(lease.get('dau_memory_rebalance')) != (args.memory_rebalance or bool(args.sizing_arm)):
        raise ValueError('stored lease does not match memory rebalance')
    if not lease.get('droplet_id'):
        create(private, lease)
    if not (private / 'host.json').exists():
        for attempt in range(5):
            try:
                cloud.bind_ready_host(private / 'lease.json', seconds=120)
                break
            except TimeoutError:
                if attempt == 4:
                    raise
    print((private / 'host.json').read_text())


if __name__ == '__main__':
    main()
