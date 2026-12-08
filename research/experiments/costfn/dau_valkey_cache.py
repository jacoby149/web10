"""Private Valkey cache for the isolated 900-reader DAU experiment."""
import json
import socket
import threading

from dau_shared_cache import ROW_LIMIT, TAG, encode, sha

SOCKET = '/dau-valkey/cache.sock'
POLICY = 'valkey-lru-v1'
VERSION = 'dau:version'
TTL = 3600
ADVANCE = """
local old = redis.call('GET', KEYS[1])
local epoch = 0
if old then
    local split = string.find(old, ':', 1, true)
    epoch = tonumber(string.sub(old, 1, split - 1))
    if string.sub(old, split + 1) == ARGV[1] then return epoch end
end
epoch = epoch + 1
redis.call('SET', KEYS[1], tostring(epoch) .. ':' .. ARGV[1])
return epoch
"""


class Unavailable(Exception):
    pass


class Connection:
    """One synchronous Unix socket per worker thread; bounded scalar RESP2 only."""
    def __init__(self, path=SOCKET):
        self.path = path
        self.local = threading.local()

    def close(self):
        handle = getattr(self.local, 'handle', None)
        if handle:
            self.local.handle = None
            sock, stream = handle
            stream.close()
            sock.close()

    def command(self, *parts):
        try:
            if not getattr(self.local, 'handle', None):
                sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
                sock.settimeout(0.05)
                try:
                    sock.connect(self.path)
                    self.local.handle = sock, sock.makefile('rb')
                except BaseException:
                    sock.close()
                    raise
            sock, stream = self.local.handle
            args = [p if isinstance(p, bytes) else str(p).encode() for p in parts]
            sock.sendall(b'*%d\r\n' % len(args) + b''.join(b'$%d\r\n%s\r\n' % (len(a), a) for a in args))
            line = stream.readline(4096)
            if not line.endswith(b'\r\n'):
                raise Unavailable('invalid Valkey response')
            kind, value = line[:1], line[1:-2]
            if kind == b'+':
                return value
            if kind == b':':
                return int(value)
            if kind == b'$':
                size = int(value)
                if size == -1:
                    return None
                if not 0 <= size <= ROW_LIMIT + 64:
                    raise Unavailable('oversized Valkey response')
                raw = stream.read(size + 2)
                if len(raw) == size + 2 and raw.endswith(b'\r\n'):
                    return raw[:-2]
            raise Unavailable('Valkey rejected cache command')
        except (OSError, ValueError, Unavailable) as error:
            self.close()
            raise Unavailable('private Valkey connection unavailable') from error


class ValkeyCache:
    def __init__(self, path=SOCKET):
        self.client = Connection(path)

    def observe_version(self, fingerprint):
        try:
            old = self.client.command('GET', VERSION)
            if old:
                epoch, cached = old.split(b':', 1)
                if cached == fingerprint.encode():
                    return int(epoch)
            return self.client.command('EVAL', ADVANCE, 1, VERSION, fingerprint)
        except Unavailable:
            # No version means no cache use. The caller's canonical check remains.
            return None

    def obtain(self, kind, epoch, fingerprint, inputs, build, count):
        key = 'dau:sql:' + sha(encode((TAG, kind, epoch, fingerprint, inputs)))
        try:
            found = self.client.command('GET', key)
        except Unavailable:
            count(kind, 'read_busy')
            count(kind, 'miss')
            return build()
        if found is not None:
            checksum, raw = found[:64], found[64:]
            if checksum != sha(raw).encode():
                raise ValueError('derived SQL cache checksum mismatch')
            count(kind, 'hit')
            return json.loads(raw)
        value = build()
        count(kind, 'miss')
        raw = encode(value)
        if len(raw) <= ROW_LIMIT:
            payload = sha(raw).encode() + raw
            try:
                result = self.client.command('SET', key, payload, 'NX', 'EX', TTL)
                if result is None:
                    prior = self.client.command('GET', key)
                    if prior is not None and prior != payload:
                        raise ValueError('concurrent derived SQL render did not produce identical bytes')
            except Unavailable:
                count(kind, 'write_deferred')
        return value

    def state(self):
        # The dedicated server can contain only the optional canonical version
        # plus cached forms. No cache hit/touch is needed to check coldness.
        entries = self.client.command('DBSIZE') - self.client.command('EXISTS', VERSION)
        if entries < 0:
            raise ValueError('invalid Valkey cache size')
        return dict(policy=POLICY, entries=entries, segments=[dict(entries=entries)] if entries else [])
