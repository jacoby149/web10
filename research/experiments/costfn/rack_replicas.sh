#!/usr/bin/env bash
# Three throwaway ClickHouse servers and one Keeper for rack_replicas.py. Run on VM 104
# from a web10 checkout: rack_replicas.sh API_IMAGE OUT_DIR [MODE...]
set -euo pipefail
image=$1; out=$(mkdir -p "$2" && cd "$2" && pwd); repo=$(cd "$(dirname "$0")/../../.." && pwd)
ch=clickhouse/clickhouse-server:26.10.4.207; net=web10-replicas; conf=$(mktemp -d)
clean() { docker rm -fv web10-r1 web10-r2 web10-r3 web10-keeper >/dev/null 2>&1 || true; docker network rm $net >/dev/null 2>&1 || true; }
clean; trap 'clean; rm -rf "$conf"' EXIT
chmod 755 "$conf"
cat > "$conf/keeper.xml" <<'X'
<clickhouse><listen_host>0.0.0.0</listen_host><keeper_server><tcp_port>9181</tcp_port><server_id>1</server_id>
<log_storage_path>/var/lib/clickhouse/coordination/log</log_storage_path><snapshot_storage_path>/var/lib/clickhouse/coordination/snapshots</snapshot_storage_path>
<raft_configuration><server><id>1</id><hostname>keeper</hostname><port>9234</port></server></raft_configuration></keeper_server></clickhouse>
X
chmod 644 "$conf/keeper.xml"
docker network create $net >/dev/null
docker run -d --name web10-keeper --network $net --hostname keeper --network-alias keeper --cpus 2 --memory 2g \
  -e CLICKHOUSE_SKIP_USER_SETUP=1 -v "$conf/keeper.xml:/etc/clickhouse-server/config.d/keeper.xml:ro" $ch >/dev/null
for r in r1 r2 r3; do
  cat > "$conf/$r.xml" <<X
<clickhouse><listen_host>0.0.0.0</listen_host><interserver_http_host>$r</interserver_http_host><interserver_http_port>9009</interserver_http_port>
<zookeeper><node><host>keeper</host><port>9181</port></node></zookeeper></clickhouse>
X
  chmod 644 "$conf/$r.xml"
  docker run -d --name web10-$r --network $net --hostname $r --network-alias $r --cpus 3 --memory 4g \
    -e CLICKHOUSE_USER=web10 -e CLICKHOUSE_PASSWORD=web10 -e CLICKHOUSE_DEFAULT_ACCESS_MANAGEMENT=1 \
    -v "$conf/$r.xml:/etc/clickhouse-server/config.d/replica.xml:ro" $ch >/dev/null
done
for r in r1 r2 r3; do
  for _ in $(seq 60); do docker exec web10-$r clickhouse-client --user web10 --password web10 -q "SELECT count() FROM system.zookeeper WHERE path = '/'" >/dev/null 2>&1 && break; sleep 1; done
done
docker run --rm --network $net -v "$repo:/repo:ro" -v "$out:/out" -e PYTHONDONTWRITEBYTECODE=1 \
  -e PYTHONPATH=/repo/api -e PROVIDER=node -e PRIVATE_KEY=test -w /repo "$image" \
  /web10/.venv/bin/python research/experiments/costfn/rack_replicas.py "${@:3}"
