import asyncio
from contextlib import asynccontextmanager
from threading import Event, get_ident
from types import SimpleNamespace

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import middleware
from app.services.request_log_writer import RequestLogWriter


@pytest.mark.parametrize(("capacity", "burst_size"), [(1, 24), (1024, 1100)])
async def test_http_stays_responsive_while_log_sink_and_queue_are_full(monkeypatch, caplog, capacity, burst_size):
    loop = asyncio.get_running_loop()
    started, release = asyncio.Event(), Event()
    inserts = []
    event_loop_thread = get_ident()

    def insert(*args, **kwargs):
        inserts.append(get_ident())
        loop.call_soon_threadsafe(started.set)
        assert release.wait(10), "blocked sink was never released"

    monkeypatch.setattr(middleware.ch, "client", SimpleNamespace(insert=insert))
    app = FastAPI()
    app.middleware("http")(middleware.log_requests)
    app.state.request_log_writer = RequestLogWriter(middleware._insert_log, capacity=capacity)

    @app.get("/reader")
    async def reader():
        return {"ok": True}

    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            first = await asyncio.wait_for(client.get("/reader"), 1)
            assert first.json() == {"ok": True}
            await asyncio.wait_for(started.wait(), 1)
            burst = [client.get("/reader") for _ in range(burst_size)]
            replies = await asyncio.wait_for(asyncio.gather(*burst), 5)
            assert all(response.json() == {"ok": True} for response in replies)
            assert len(inserts) == 1 and inserts[0] != event_loop_thread
    finally:
        release.set()
        await middleware.stop_request_logging(app)
    assert len(inserts) == capacity + 1
    assert f"dropped={burst_size - capacity}" in caplog.text
    assert app.state.request_log_writer.snapshot() == dict(
        accepted=capacity + 1,
        written=capacity + 1,
        pending=0,
        dropped=burst_size - capacity,
        failed=0,
        peak_pending=capacity + 1,
        queue_capacity=capacity,
    )


def test_lifespan_drains_accepted_rows_and_reopens_on_next_start(monkeypatch):
    rows = []

    def insert(table, values, column_names):
        assert table == "logs"
        rows.extend(dict(zip(column_names, row, strict=True)) for row in values)

    monkeypatch.setattr(middleware.ch, "client", SimpleNamespace(insert=insert))

    @asynccontextmanager
    async def lifespan(app):
        middleware.start_request_logging(app)
        yield
        await middleware.stop_request_logging(app)

    app = FastAPI(lifespan=lifespan)
    app.middleware("http")(middleware.log_requests)

    @app.get("/item/{name}")
    async def item(name: str):
        return {"name": name}

    for count in (1, 2):
        with TestClient(app) as client:
            assert client.get("/item/example").json() == {"name": "example"}
        assert len(rows) == count
        assert rows[-1]["path"] == "/item/{name}"
        assert not app.state.request_log_writer.offer({})


def test_blocked_sink_cannot_hold_up_shutdown(caplog):
    started, release = Event(), Event()

    def blocked(_):
        started.set()
        assert release.wait(5)

    writer = RequestLogWriter(blocked)
    try:
        assert writer.offer({}) and started.wait(1)
        writer.close(timeout=0)
        assert "pending=1" in caplog.text
        assert not writer.offer({})
    finally:
        release.set()
        writer.close()


def test_failed_insert_does_not_stop_writer_or_log_row_contents(caplog):
    written = []

    def insert(row):
        if row["id"] == 1:
            raise RuntimeError("private driver detail")
        written.append(row["id"])

    writer = RequestLogWriter(insert)
    assert writer.offer({"id": 1})
    assert writer.offer({"id": 2})
    writer.close()
    assert written == [2]
    assert "insert_failed=1" in caplog.text and "private driver detail" not in caplog.text
