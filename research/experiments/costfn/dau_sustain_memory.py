"""Non-additive process/cgroup readings and a separate additive host snapshot."""

from pathlib import Path
import json

from dau_serving_bundle import compact_caps, GIB, SLOT_EXPANDED_CAPS

DAU_API_NOFILE = 65536


def meminfo(text):
    result = {}
    for line in text.splitlines():
        key, _, tail = line.partition(':')
        fields = tail.split()
        if len(fields) == 2 and fields[1] == 'kB':
            result[key] = int(fields[0]) * 1024
    return result


def memory_stat(text):
    return {key: int(value) for key, value in (line.split() for line in text.splitlines())}


def expanded_budget(usable_bytes):
    reserved_caps = SLOT_EXPANDED_CAPS['api_bytes'] + SLOT_EXPANDED_CAPS['container_bytes']
    reserve = usable_bytes - reserved_caps
    if reserve < 55 * GIB // 4:
        raise ValueError('expanded caps would leave less than 13.75 GiB on this guest')
    return dict(**SLOT_EXPANDED_CAPS, guest_usable_bytes=usable_bytes, unassigned_bytes=reserve)


def expanded_server_xml(text, server_bytes):
    old_cap = f'<max_server_memory_usage>{22 * GIB}</max_server_memory_usage>'
    new_cap = f'<max_server_memory_usage>{server_bytes}</max_server_memory_usage>'
    end = '</clickhouse>'
    if text.count(end) != 1 or text.count(old_cap) + text.count(new_cap) != 1:
        raise ValueError('expected the exact owned server memory setting')
    text = text.replace(old_cap, new_cap)
    if '<max_server_memory_usage_to_ram_ratio>' not in text:
        # The default 0.9 clips the explicit 74 GiB to 72 GiB in an 80 GiB
        # cgroup. The ratio ceiling is 75 GiB; the explicit cap remains 74.
        text = text.replace(end, '    <max_server_memory_usage_to_ram_ratio>0.9375</max_server_memory_usage_to_ram_ratio>\n' + end)
    elif text.count('<max_server_memory_usage_to_ram_ratio>0.9375</max_server_memory_usage_to_ram_ratio>') != 1:
        raise ValueError('unexpected ratio ceiling in the owned server config')
    return text


def expand_portable_overlay(root, *, proc=Path('/proc')):
    root = Path(root).resolve()
    budget = expanded_budget(meminfo((proc / 'meminfo').read_text())['MemTotal'])
    work = json.loads((root.parent / 'portable-work.json').read_bytes())
    overlay_path = root / 'portable.overlay.json'
    if (root.parent.name != 'dau-slots-expanded' or work.get('state_root') != str(root)
            or work.get('status') != 'NATIVE_REVALIDATION_REQUIRED' or work.get('compose_overlay') != str(overlay_path)):
        raise ValueError('memory expansion requires the separate verified writable copy')
    overlay = json.loads(overlay_path.read_bytes())
    service = overlay['services']['clickhouse']
    config = root / 'dau-memory.xml'
    bind = f'{config}:/etc/clickhouse-server/config.d/costfn-memory.xml:ro'
    old_xml = config.read_text()
    if int(service['mem_limit']) not in (28 * GIB, budget['container_bytes']) or service['volumes'].count(bind) != 1:
        raise ValueError('expected original or preflight-stopped envelope on the separate copy')
    if any(root.glob('dau-cache-stage-*.json')):
        raise ValueError('refusing to change an expanded cell once the runner stages begin')
    config.write_text(expanded_server_xml(old_xml, budget['server_bytes']))
    service['mem_limit'] = str(budget['container_bytes'])
    overlay_path.write_text(json.dumps(overlay))
    return budget


def compact_budget(usable_bytes, *, capped32=False, rebalance=False):
    if rebalance and not capped32:
        raise ValueError('the rebalanced envelope requires capped 32-vCPU memory')
    caps = compact_caps({'dau_memory_rebalance': rebalance})
    reserved = sum(caps[key] for key in ('api_bytes', 'container_bytes', 'minio_bytes'))
    minimum_reserve = 15 * GIB // 4 if capped32 else 4 * GIB
    if usable_bytes - reserved < minimum_reserve:
        raise ValueError('compact caps require the declared unassigned guest RAM')
    return dict(**caps, guest_usable_bytes=usable_bytes, unassigned_bytes=usable_bytes - reserved)


def compact_portable_overlay(root, *, proc=Path('/proc'), capped32=False, rebalance=False):
    budget = compact_budget(meminfo((proc / 'meminfo').read_text())['MemTotal'], capped32=capped32, rebalance=rebalance)
    return unopened_overlay(root, budget)


def sizing_portable_overlay(root, lease, *, proc=Path('/proc')):
    from dau_sizing import for_record

    shape = for_record(lease)
    if shape is None or any(item.startswith('mem=') for item in (proc / 'cmdline').read_text().split()):
        raise ValueError('admitted uncapped sizing guest required')
    return unopened_overlay(root, shape.budget(meminfo((proc / 'meminfo').read_text())['MemTotal']))


def unopened_overlay(root, budget):
    root = Path(root).resolve()
    work = json.loads((root.parent / 'portable-work.json').read_bytes())
    overlay_path = root / 'portable.overlay.json'
    if (root.parent.name != 'writer-arm' or work.get('state_root') != str(root)
            or work.get('status') != 'NATIVE_REVALIDATION_REQUIRED' or work.get('compose_overlay') != str(overlay_path)
            or any(root.glob('dau-cache-stage-*.json'))):
        raise ValueError('compact envelope requires the unopened verified working copy')
    overlay = json.loads(overlay_path.read_bytes())
    service = overlay['services']['clickhouse']
    config = root / 'dau-memory.xml'
    bind = f'{config}:/etc/clickhouse-server/config.d/costfn-memory.xml:ro'
    old = f'<max_server_memory_usage>{22 * GIB}</max_server_memory_usage>'
    text = config.read_text()
    if int(service['mem_limit']) != 28 * GIB or service['volumes'].count(bind) != 1 or text.count(old) != 1:
        raise ValueError('expected untouched sealed ClickHouse envelope')
    config.write_text(text.replace(old, f"<max_server_memory_usage>{budget['server_bytes']}</max_server_memory_usage>"))
    service['mem_limit'] = str(budget['container_bytes'])
    overlay_path.write_text(json.dumps(overlay))
    return budget


def account(host, engine, api, *, engine_current, api_current, api_rss, engine_cap, server_cap):
    """Host occupied = total minus free; do not add cgroup usage to it.

    Cgroup anonymous bytes exclude file-backed cache. The residual is labelled,
    not asserted to be pure kernel/OS usage: it includes other processes, shared
    memory, slab and counter skew. Reclaimable slab is not page cache.
    """
    occupied = host['MemTotal'] - host['MemFree']
    page_cache = host['Buffers'] + host['Cached'] - host['Shmem']
    engine_anon, api_anon = engine['anon'], api['anon']
    residual = occupied - page_cache - engine_anon - api_anon
    consistent = min(occupied, page_cache, engine_anon, api_anon, residual) >= 0
    return dict(host=dict(total_bytes=host['MemTotal'], available_bytes=host['MemAvailable'],
        occupied_bytes=occupied, page_cache_and_buffers_bytes=page_cache,
        os_other_and_unattributed_bytes=residual, partition_consistent=consistent),
        engine=dict(cgroup_current_bytes=engine_current, cgroup_anon_bytes=engine_anon,
            cgroup_file_bytes=engine['file'], container_cap_bytes=engine_cap, server_cap_bytes=server_cap),
        api=dict(cgroup_current_bytes=api_current, cgroup_anon_bytes=api_anon,
            cgroup_file_bytes=api['file'], process_rss_bytes=api_rss),
        scope='cgroup current and process RSS overlap host cache; sum only host partition terms')


def cgroup(pid, proc, cgroups):
    if type(pid) is not int or pid < 1:
        raise ValueError('container must have a live host PID')
    entry = (proc / str(pid) / 'cgroup').read_text().splitlines()
    paths = [line[3:] for line in entry if line.startswith('0::/')]
    if len(paths) != 1 or paths[0] == '/':
        raise ValueError('one isolated cgroup v2 memory controller required')
    path = (cgroups / paths[0].lstrip('/')).resolve()
    if not path.is_relative_to(cgroups.resolve()):
        raise ValueError('cgroup path escapes the host mount')
    return path


def boundary(engine_pid, api_pid, *, proc=Path('/proc'), cgroups=Path('/sys/fs/cgroup')):
    result = {}
    for name, pid in (('engine', engine_pid), ('api', api_pid)):
        path = cgroup(pid, proc, cgroups)
        stats = memory_stat((path / 'memory.stat').read_text())
        result[name] = dict(current_bytes=int((path / 'memory.current').read_text()),
            peak_bytes=int((path / 'memory.peak').read_text()), cap_bytes=int((path / 'memory.max').read_text()),
            events=memory_stat((path / 'memory.events').read_text()),
            vm={key: stats[key] for key in ('anon', 'file', 'pgfault', 'pgmajfault', 'pgscan', 'pgsteal',
                'pgscan_direct', 'pgsteal_direct', 'workingset_refault_anon', 'workingset_refault_file') if key in stats})
    return result


def sample(engine_pid, api_pid, *, engine_cap, server_cap, proc=Path('/proc'), cgroups=Path('/sys/fs/cgroup')):
    engine = cgroup(engine_pid, proc, cgroups)
    api = cgroup(api_pid, proc, cgroups)
    if engine.is_relative_to(api) or api.is_relative_to(engine):
        raise ValueError('separate non-overlapping API and engine cgroups required')
    if int((engine / 'memory.max').read_text()) != engine_cap:
        raise ValueError('live engine cgroup cap differs from admission')
    pids = {int(pid) for pid in (api / 'cgroup.procs').read_text().split()}
    if api_pid not in pids:
        raise ValueError('API process no longer belongs to its admitted cgroup')
    rss = sum(meminfo((proc / str(pid) / 'status').read_text())['VmRSS'] for pid in pids)
    return account(meminfo((proc / 'meminfo').read_text()),
        memory_stat((engine / 'memory.stat').read_text()), memory_stat((api / 'memory.stat').read_text()),
        engine_current=int((engine / 'memory.current').read_text()),
        api_current=int((api / 'memory.current').read_text()), api_rss=rss,
        engine_cap=engine_cap, server_cap=server_cap)


def api_descriptors(api_pid, *, proc=Path('/proc'), cgroups=Path('/sys/fs/cgroup')):
    group = cgroup(api_pid, proc, cgroups)
    result = []
    for pid in sorted({int(part) for part in (group / 'cgroup.procs').read_text().split()}):
        directory = proc / str(pid)
        try:
            limit = next(line.split()[-3:-1] for line in (directory / 'limits').read_text().splitlines()
                if line.startswith('Max open files'))
            count = sum(1 for _ in (directory / 'fd').iterdir())
        except FileNotFoundError:
            # A short-lived child may exit between reading cgroup.procs and its
            # proc directory. The actual API container PID must still be present.
            continue
        result.append(dict(pid=pid, open=count, soft=int(limit[0]), hard=int(limit[1])))
    if api_pid not in {row['pid'] for row in result}:
        raise ValueError('owned API process disappeared during descriptor sample')
    return result
