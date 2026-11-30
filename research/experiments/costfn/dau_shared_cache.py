"""Process-shared derived SQL cache for the sealed DAU research cell only."""
from contextlib import contextmanager
from functools import wraps
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import threading
import time

from dau_sustain_compiled_cache import freeze


PROBATION = 8 * 1024**2
HOT = 56 * 1024**2
ROW_LIMIT = 128 * 1024
MAX_ENTRIES = 24576
TOUCH_NS = 1_000_000_000
TAG = 'form-cache-v1'


def sha(value):
    return hashlib.sha256(value).hexdigest()


def encode(value):
    return json.dumps(value, separators=(',', ':'), ensure_ascii=True).encode()


class SharedCache:
    def __init__(self, path, *, probation=PROBATION, hot=HOT, initialize=True):
        self.path, self.budgets = Path(path), (probation, hot)
        self.local = threading.local()
        if initialize:
            self.path.touch(mode=0o600, exist_ok=True)
        if not self.path.is_file() or self.path.is_symlink() or self.path.stat().st_mode & 0o077:
            raise ValueError('shared cache requires an owner-only ordinary database')
        if not initialize:
            return
        connection = self.conn(timeout=15)
        connection.execute('PRAGMA journal_mode=WAL')
        connection.executescript('''
            CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, kind TEXT NOT NULL, payload BLOB NOT NULL,
                checksum TEXT NOT NULL, bytes INTEGER NOT NULL, hot INTEGER NOT NULL, seen INTEGER NOT NULL);
            CREATE INDEX IF NOT EXISTS cache_lru ON cache(hot,seen,key);
            CREATE TABLE IF NOT EXISTS versions (only INTEGER PRIMARY KEY CHECK(only=1),
                epoch INTEGER NOT NULL, fingerprint TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS allocation (hot INTEGER PRIMARY KEY, bytes INTEGER NOT NULL, entries INTEGER NOT NULL);
            INSERT OR IGNORE INTO allocation SELECT 0,coalesce(sum(bytes),0),count(*) FROM cache WHERE hot=0;
            INSERT OR IGNORE INTO allocation SELECT 1,coalesce(sum(bytes),0),count(*) FROM cache WHERE hot=1;
            CREATE TRIGGER IF NOT EXISTS cache_add AFTER INSERT ON cache BEGIN
                UPDATE allocation SET bytes=bytes+NEW.bytes,entries=entries+1 WHERE hot=NEW.hot;
            END;
            CREATE TRIGGER IF NOT EXISTS cache_remove AFTER DELETE ON cache BEGIN
                UPDATE allocation SET bytes=bytes-OLD.bytes,entries=entries-1 WHERE hot=OLD.hot;
            END;
            CREATE TRIGGER IF NOT EXISTS cache_promote AFTER UPDATE OF hot ON cache WHEN OLD.hot != NEW.hot BEGIN
                UPDATE allocation SET bytes=bytes-OLD.bytes,entries=entries-1 WHERE hot=OLD.hot;
                UPDATE allocation SET bytes=bytes+NEW.bytes,entries=entries+1 WHERE hot=NEW.hot;
            END;
        ''')
        connection.execute('PRAGMA busy_timeout=3')

    def conn(self, timeout=0.003):
        if not hasattr(self.local, 'connection'):
            result = sqlite3.connect(self.path, timeout=timeout, isolation_level=None)
            try:
                result.execute('PRAGMA synchronous=NORMAL')
                result.execute('PRAGMA cache_size=-128')
                result.execute('PRAGMA wal_autocheckpoint=256')
                result.execute('PRAGMA journal_size_limit=4194304')
            except sqlite3.OperationalError:
                result.close()
                raise
            self.local.connection = result
        return self.local.connection

    @contextmanager
    def write(self):
        connection = self.conn()
        connection.execute('BEGIN IMMEDIATE')
        try:
            yield connection
        except BaseException:
            connection.rollback()
            raise
        else:
            connection.commit()

    def observe_version(self, fingerprint):
        """Advance the cache namespace when the live canonical authority changes."""
        sql = 'SELECT epoch,fingerprint FROM versions WHERE only=1'
        try:
            row = self.conn().execute(sql).fetchone()
            if row and row[1] == fingerprint:
                return row[0]
            with self.write() as connection:
                row = connection.execute(sql).fetchone()
                if row and row[1] == fingerprint:
                    return row[0]
                epoch = 1 if row is None else row[0] + 1
                connection.execute('INSERT OR REPLACE INTO versions VALUES(1,?,?)', (epoch, fingerprint))
                return epoch
        except sqlite3.OperationalError as error:
            if not contended(error):
                raise
            return None  # Native certification remains; no cache is consulted.

    def evict(self, connection, segment):
        total, count = connection.execute('SELECT bytes,entries FROM allocation WHERE hot=?', (segment,)).fetchone()
        while (total > self.budgets[segment] or count > MAX_ENTRIES // 2):
            key, size = connection.execute('SELECT key,bytes FROM cache WHERE hot=? ORDER BY seen,key LIMIT 1',
                (segment,)).fetchone()
            connection.execute('DELETE FROM cache WHERE key=?', (key,))
            total -= size
            count -= 1

    def obtain(self, kind, epoch, fingerprint, inputs, build, count):
        key = sha(encode((TAG, kind, epoch, fingerprint, inputs)))
        select = 'SELECT payload,checksum,hot,seen FROM cache WHERE key=?'
        try:
            connection = self.conn()
            row = connection.execute(select, (key,)).fetchone()
        except sqlite3.OperationalError as error:
            if not contended(error):
                raise
            count(kind, 'read_busy')
            count(kind, 'miss')
            return build()
        stamp = time.monotonic_ns()
        if row is not None:
            raw, checksum, hot, seen = row
            if sha(raw) != checksum:
                raise ValueError('derived SQL cache checksum mismatch')
            try:
                if hot and stamp - seen >= TOUCH_NS:
                    connection.execute('UPDATE cache SET seen=max(seen,?) WHERE key=?', (stamp, key))
                elif not hot:
                    with self.write() as writer:
                        writer.execute('UPDATE cache SET seen=max(seen,?),hot=1 WHERE key=?', (stamp, key))
                        self.evict(writer, 1)
            except sqlite3.OperationalError as error:
                if not contended(error):
                    raise
                count(kind, 'write_deferred')
            count(kind, 'hit')
            return json.loads(raw)
        value = build()
        count(kind, 'miss')
        raw = encode(value)
        if len(raw) <= min(ROW_LIMIT, self.budgets[0]):
            try:
                with self.write() as writer:
                    existing = writer.execute(select, (key,)).fetchone()
                    if existing is not None and existing[0] != raw:
                        raise ValueError('concurrent derived SQL render did not produce identical bytes')
                    if existing is None:
                        writer.execute('INSERT INTO cache VALUES(?,?,?,?,?,0,?)',
                            (key, kind, raw, sha(raw), len(raw), stamp))
                        self.evict(writer, 0)
            except sqlite3.OperationalError as error:
                if not contended(error):
                    raise
                count(kind, 'write_deferred')
        return value

    def state(self):
        rows = self.conn().execute('SELECT kind,hot,count(*),sum(bytes) FROM cache GROUP BY kind,hot')
        return dict(segments=[dict(kind=k, hot=bool(h), entries=n, payload_bytes=b) for k,h,n,b in rows],
            probation_bytes=self.budgets[0], hot_bytes=self.budgets[1], max_entries=MAX_ENTRIES,
            on_disk_bytes={suffix or 'db': os.path.getsize(str(self.path) + suffix)
                for suffix in ('', '-wal', '-shm') if Path(str(self.path) + suffix).exists()})


def contended(error):
    return (getattr(error, 'sqlite_errorcode', 0) & 255) in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED)


def resolution(cache, version, count, label, render):
    @wraps(render)
    def cached(*args, **kwargs):
        active = version()
        if active is None:
            return render(*args, **kwargs)
        try:
            exact = freeze((args, kwargs))
        except TypeError:
            return render(*args, **kwargs)
        epoch, fingerprint, reader = active
        return cache.obtain('resolution:' + label, epoch, fingerprint, (reader, exact),
            lambda: render(*args, **kwargs), count)
    return cached
