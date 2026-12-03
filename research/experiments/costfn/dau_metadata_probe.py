"""Local A/B over the actual ASGI middleware with a controlled blocking sink."""
import asyncio
from importlib.util import module_from_spec, spec_from_file_location
import json
from pathlib import Path
import socket
import sys
from threading import get_ident
from time import perf_counter, sleep
from types import ModuleType, SimpleNamespace
from unittest.mock import patch

import httpx
import uvicorn
from fastapi import FastAPI

from dau_ingress import LoopProbe


def load_middleware(insert):
    modules = {name: ModuleType(name) for name in ('app', 'app.services', 'app.v3', 'app.v3.services')}
    modules['app.v3.services'].clickhouse = SimpleNamespace(client=SimpleNamespace(insert=insert))
    root = Path(__file__).resolve().parents[3] / 'api/app'
    name = 'app.services.request_log_writer'
    writer_spec = spec_from_file_location(name, root / 'services/request_log_writer.py')
    writer = module_from_spec(writer_spec)
    writer_spec.loader.exec_module(writer)
    modules[name] = writer
    spec = spec_from_file_location('dau_probe_actual_middleware', root / 'middleware.py')
    module = module_from_spec(spec)
    with patch.dict(sys.modules, modules):
        spec.loader.exec_module(module)
    return module


async def drive(base, count):
    async def read(client):
        start = perf_counter()
        response = await client.get('/reader')
        if response.status_code != 200 or response.json() != {'ok': True}:
            raise ValueError('changed HTTP response')
        return (perf_counter() - start) * 1000

    async with httpx.AsyncClient(base_url=base, trust_env=False) as client:
        return await asyncio.gather(*(read(client) for _ in range(count)))


async def experiment(defer, *, count=48, delay=0.020):
    loop_thread, rows, insert_threads = get_ident(), [], set()

    def insert(table, values, column_names):
        if table != 'logs' or len(values) != 1:
            raise ValueError('expected exactly one API metadata observation')
        sleep(delay)  # local controlled stand-in for a synchronous socket wait
        row = dict(zip(column_names, values[0], strict=True))
        rows.append({key: value for key, value in row.items() if key not in ('ts', 'latency_ms')})
        insert_threads.add(get_ident())

    middleware = load_middleware(insert)
    app = FastAPI()
    tasks = set()

    def offer_blocking(row):
        async def insert_on_loop():
            middleware._insert_log(row)

        task = asyncio.create_task(insert_on_loop())
        tasks.add(task)
        task.add_done_callback(tasks.discard)

    if defer:
        middleware.start_request_logging(app)
    else:
        # Recreate the previous create_task + synchronous insert on the loop.
        app.state.request_log_writer = SimpleNamespace(offer=offer_blocking)
    app.middleware('http')(middleware.log_requests)

    @app.get('/reader')
    async def read():
        return {'ok': True}

    loop = asyncio.get_running_loop()
    probe = LoopProbe(loop, interval=0.005)
    try:
        with socket.socket() as listener:
            listener.bind(('127.0.0.1', 0))
            config = uvicorn.Config(app, http='h11', lifespan='off', log_config=None, access_log=False)
            config.load()
            state = uvicorn.Server(config).server_state
            server = await loop.create_server(lambda: config.http_protocol_class(config, state, {}), sock=listener)
            async with server:
                url = f'http://127.0.0.1:{listener.getsockname()[1]}'
                timings = await asyncio.to_thread(lambda: asyncio.run(drive(url, count)))
                await asyncio.sleep(0.010)
    finally:
        probe.handle.cancel()
        if defer:
            await middleware.stop_request_logging(app)
        else:
            await asyncio.gather(*tasks)
    if len(rows) != count or (insert_threads == {loop_thread}) == defer or len(insert_threads) != 1:
        raise ValueError('requests, writes, or thread affinity failed to reconcile')
    return dict(http_p95_ms=sorted(timings)[(len(timings) * 95 + 99) // 100 - 1],
        loop_max_lag_ms=max(lag for _, lag in probe.samples) / 1e6, inserts=len(rows)), rows


async def main():
    control, control_rows = await experiment(False)
    treatment, treatment_rows = await experiment(True)
    if control_rows != treatment_rows:
        raise ValueError('the two arms did not preserve the same metadata content')
    print(json.dumps(dict(control=control, treatment=treatment, exact_metadata=True), indent=2))


if __name__ == '__main__':
    asyncio.run(main())
