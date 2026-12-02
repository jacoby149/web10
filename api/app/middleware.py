import asyncio
import time
from datetime import UTC, datetime

from fastapi import Request

from app.services.request_log_writer import RequestLogWriter
from app.v3.services import clickhouse as ch

_LOG_COLUMNS = (
    "ts",
    "service",
    "level",
    "method",
    "path",
    "status",
    "latency_ms",
    "user_key",
    "origin",
    "message",
    "request_body",
    "response_body",
    "meta",
)


def _insert_log(row: dict) -> None:
    # Resolve the blocking driver's thread-local connection on the writer thread.
    ch.client.insert("logs", [[row[column] for column in _LOG_COLUMNS]], column_names=list(_LOG_COLUMNS))


def start_request_logging(app) -> None:
    app.state.request_log_writer = RequestLogWriter(_insert_log)


async def stop_request_logging(app) -> None:
    writer = getattr(app.state, "request_log_writer", None)
    if writer is not None:
        await asyncio.to_thread(writer.close)


def _request_log_writer(request: Request) -> RequestLogWriter | None:
    # Standalone ASGI fixtures may not install the node's lifecycle handlers.
    return getattr(getattr(request.scope.get("app"), "state", None), "request_log_writer", None)


async def log_requests(request: Request, call_next):
    start = time.perf_counter()

    response = await call_next(request)
    latency_ms = int((time.perf_counter() - start) * 1000)
    status_code = response.status_code
    # Only server-defined routing metadata is safe; raw paths/headers can carry secrets.
    path = getattr(request.scope.get("route"), "path", "") or "<unmatched>"
    method = (
        request.method
        if request.method in {"GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "TRACE", "CONNECT"}
        else "OTHER"
    )

    level = "info"
    if status_code >= 500:
        level = "error"
    elif status_code >= 400:
        level = "warn"

    writer = _request_log_writer(request)
    if writer is not None:
        writer.offer(
            {
                "ts": datetime.now(UTC),
                "service": "api",
                "level": level,
                "method": method,
                "path": path,
                "status": status_code,
                "latency_ms": latency_ms,
                "user_key": "",
                "origin": "",
                "message": f"{method} {path} -> {status_code}",
                "request_body": "",
                "response_body": "",
                "meta": "",
            }
        )

    return response
