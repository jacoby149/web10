"""Admitted untimed delivery refresh through the original serving path."""
from datetime import UTC, datetime, timedelta

from arm_f_native import save
from arm_satellite_sql import literal as q
from costfn_task import digest, read
import dau_sustain_native_audit as native
from dau_slot_portable import DIRECT_REFRESH_SHA


def rebind(root, session, packets, before):
    """Read-only proof of the exact prior append; never renew its clock."""
    from core_feed import wire

    source = root / 'dau-prior-direct-refresh.json'
    if digest(source) != DIRECT_REFRESH_SHA:
        raise ValueError('prior direct refresh does not match the archived receipt')
    prior = read(source)
    started = datetime.fromisoformat(prior['started_utc'])
    if (prior['host'], prior['seal'], prior['rows']) != (625242667, digest(root / 'dau-prepared-snapshot-seal.json'), 3135):
        raise ValueError('prior direct refresh identity invalid')
    if not started <= datetime.now(UTC) - timedelta(minutes=1) < started + timedelta(hours=21):
        raise ValueError('prior delivery refresh is too old for a fresh timed cell')
    cutoff = 'parseDateTime64BestEffort(' + q(started.isoformat()) + ",6,'UTC')"
    rows, query = session.rows('dau_stdout_unmodified_event_census',
        'SELECT count() AS events FROM content_events WHERE seen_at < ' + cutoff)
    proof = native.native_finish(session, query)
    if rows != [{'events': before['counts'][0]['events']}]:
        raise ValueError('event population before the prior exact refresh differs from the seal')
    verify(root, session, packets, wire()['requests'][0]['payload'], started, root)
    current = read(root / 'dau-delivery-refresh.json')
    if current['rows'] != prior['rows']:
        raise ValueError('rebound event delta does not match the archived refresh')
    save(root / 'dau-stdout-refresh-rebind.json', dict(original=prior, rebound=current, sealed_event_census=proof))
    return current['rows']


def start(root, session, now):
    path = root / 'dau-delivery-refresh-start.json'
    seal = digest(root / 'dau-prepared-snapshot-seal.json')
    if not path.exists():
        save(path, dict(host=session.host_id, seal=seal, started_utc=now.isoformat()))
    value = read(path)
    if (value['host'], value['seal']) != (session.host_id, seal):
        raise ValueError('delivery refresh start belongs to a different sealed copy')
    return datetime.fromisoformat(value['started_utc'])


def verify(root, session, packets, payload, started, output):
    from dau_sustain_live import append_only_audit
    import dau_sustain_workload as wl

    expected = {(str(row['doc_id']), packet['profile']['reader'], payload['content_service'], payload['surface'])
        for packet in packets.values() for row in packet['rows'] if row.get('doc_id')}
    population = read(root / 'admission.json').get('dau_diverse_readers') or wl.READERS
    if (len(packets) != population or not expected
            or not append_only_audit(session, output, started, datetime.now(UTC))):
        raise ValueError('delivery refresh requires the complete frozen reader set and append-only history')
    cutoff = 'parseDateTime64BestEffort(' + q(started.isoformat()) + ",6,'UTC')"
    rows, identity = session.rows('dau_slot_delivery_refresh_exact_domain',
        'SELECT doc_id,reader_key,service,surface,event_type,payload,count() AS n FROM content_events WHERE seen_at >= '
        + cutoff + ' GROUP BY doc_id,reader_key,service,surface,event_type,payload ORDER BY doc_id,reader_key')
    keys = {(row['doc_id'], row['reader_key'], row['service'], row['surface']) for row in rows}
    if keys != expected or len(rows) != len(expected) or any(
            row['event_type'] != 'delivery' or row['payload'] != '' or int(row['n']) != 1 for row in rows):
        raise ValueError('refreshed delivery history differs from the exact frozen request domain')
    save(root / 'dau-delivery-refresh.json', dict(host=session.host_id,
        seal=digest(root / 'dau-prepared-snapshot-seal.json'), started_utc=started.isoformat(),
        rows=len(expected), proof=native.native_finish(session, identity)))
