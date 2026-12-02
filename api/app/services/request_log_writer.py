"""Bounded, best-effort operations logging for one API process."""

import logging
from collections.abc import Callable
from queue import Empty, Full, Queue
from threading import Event, Lock, Thread
from time import monotonic

log = logging.getLogger(__name__)


class RequestLogWriter:
    def __init__(self, write: Callable[[dict], None], *, capacity: int = 1024):
        if capacity < 1:
            raise ValueError("request log queue must be bounded")
        self._write = write
        self._queue: Queue[dict] = Queue(maxsize=capacity)
        self._lock = Lock()
        self._stopping = Event()
        self._pending = self._dropped = self._failed = 0
        self._accepted = self._peak_pending = 0
        self._warned = (0, 0)
        self._next_report = 0.0
        self._thread = Thread(target=self._run, name="web10-request-log", daemon=True)
        self._thread.start()

    def offer(self, row: dict) -> bool:
        """No waiting for sink I/O or queue capacity; shed new rows when full."""
        with self._lock:
            if self._stopping.is_set():
                return False
            try:
                self._queue.put_nowait(row)
            except Full:
                self._dropped += 1
                return False
            self._pending += 1
            self._accepted += 1
            self._peak_pending = max(self._peak_pending, self._pending)
            return True

    def snapshot(self) -> dict[str, int]:
        """Process-local counters; no row content or client data."""
        with self._lock:
            return dict(
                accepted=self._accepted,
                written=self._accepted - self._pending - self._failed,
                pending=self._pending,
                dropped=self._dropped,
                failed=self._failed,
                peak_pending=self._peak_pending,
                queue_capacity=self._queue.maxsize,
            )

    def _run(self) -> None:
        while not self._stopping.is_set() or not self._queue.empty():
            try:
                row = self._queue.get(timeout=0.1)
            except Empty:
                self._report()
                continue
            failed = False
            try:
                self._write(row)
            except Exception:
                failed = True
            finally:
                with self._lock:
                    self._pending -= 1
                    self._failed += int(failed)
            self._report()

    def _report(self) -> None:
        if monotonic() < self._next_report:
            return
        with self._lock:
            counts = self._dropped, self._failed
        if counts != self._warned:
            self._warned = counts
            self._next_report = monotonic() + 30
            # Counts only: never log driver error text, tracebacks, or rows.
            log.warning("API request log loss: dropped=%d insert_failed=%d", *counts)

    def close(self, *, timeout: float = 2.0) -> None:
        """Stop admitting logs and drain for a bounded time outside the loop."""
        with self._lock:
            self._stopping.set()
        self._thread.join(timeout)
        with self._lock:
            pending, dropped, failed = self._pending, self._dropped, self._failed
        if pending or dropped or failed:
            log.warning("API request log shutdown: pending=%d dropped=%d insert_failed=%d", pending, dropped, failed)
