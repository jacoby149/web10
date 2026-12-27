#!/usr/bin/env bash
# Nightly native ClickHouse backup. Usage: backup-clickhouse.sh <container> <directory>
# Keeps 14 days on this machine. It does not cover MinIO media or disk loss.
set -euo pipefail
container=$1 dir=$2
umask 077
mkdir -p "$dir"
name="nightly-$(date -u +%Y%m%dT%H%M%SZ).zip"
inside=/var/lib/clickhouse/backups
docker exec -u 0 "$container" sh -c "mkdir -p $inside && chown clickhouse:clickhouse $inside"
# The password stays in the container's own environment.
docker exec "$container" sh -c 'clickhouse-client -u "$CLICKHOUSE_USER" --password "$CLICKHOUSE_PASSWORD" -q "BACKUP DATABASE web10 TO File('"'$name'"')"' >/dev/null
docker cp -q "$container:$inside/$name" "$dir/$name.part"
docker exec -u 0 "$container" rm -f "$inside/$name"
python3 -m zipfile -t "$dir/$name.part" >/dev/null
mv "$dir/$name.part" "$dir/$name"
# Runs only after a verified backup, so a failing job never deletes the last good one.
find "$dir" -name 'nightly-*.zip' -mtime +14 -delete
echo "backup ok: $name ($(stat -c %s "$dir/$name") bytes)"
