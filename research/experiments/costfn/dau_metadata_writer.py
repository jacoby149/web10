"""Isolated experiment sink: keep sync metadata inserts off the reader loop."""
import asyncio
from contextvars import copy_context
from queue import Full, Queue
from threading import Thread


class MetadataWriter:
    def __init__(self, insert, *, capacity=1024):
        if type(capacity) is not int or capacity < 1:
            raise ValueError('positive bounded metadata queue required')
        self.insert = insert
        self.queue = Queue(maxsize=capacity)
        self.accepted = self.written = self.dropped = self.errors = 0
        self.closed = False
        self.thread = Thread(target=self.run, name='dau-metadata-writer', daemon=True)
        self.thread.start()

    async def enqueue(self, row):
        if self.closed:
            raise RuntimeError('metadata writer already closed')
        try:
            self.queue.put_nowait((copy_context(), dict(row)))
        except Full:
            self.dropped += 1
        else:
            self.accepted += 1

    def run(self):
        with asyncio.Runner() as runner:
            while (item := self.queue.get()) is not None:
                context, row = item
                try:
                    runner.run(self.insert(row), context=context)
                except Exception:
                    self.errors += 1
                else:
                    # The existing middleware is best-effort and may catch a
                    # driver error: native output still requires its own census.
                    self.written += 1

    def finish(self, timeout=30):
        """Called by the controller after HTTP drain, never by a request."""
        self.closed = True
        self.queue.put(None, timeout=timeout)
        self.thread.join(timeout)
        if self.thread.is_alive() or self.dropped or self.errors or self.accepted != self.written:
            raise ValueError('metadata writer lost or failed observations')
        return self.written
