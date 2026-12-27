"""Research-only correlation for the production request-log writer."""
from time import monotonic, sleep

from arm_f_native import save
from arm_satellite_sql import literal as q


def instrument(writer, request, observer):
    offer, write = writer.offer, writer._write

    def observed_offer(row):
        state = request.get()
        if state and state['phase'] in ('CAL', 'CAL-BURST'):
            row = dict(row, _dau_metadata_id=state['request_id'])
        return offer(row)

    def observed_write(row):
        key = row.pop('_dau_metadata_id', None)
        if key is None:
            return write(row)
        token = observer.set({'request_id': key})
        try:
            return write(row)
        finally:
            observer.reset(token)

    writer._write = observed_write
    writer.offer = observed_offer


def native_logs(session, output, responses, *, timeout=120, expected=4992):
    from dau_sustain_native_audit import native_finish

    ids = [f'F_WRITE:{key}' for row in responses for key in row['request_ids']]
    if len(ids) != expected or len(set(ids)) != expected:
        raise ValueError('exact timed metadata log IDs required')
    pending, verified = set(ids), []
    until = monotonic() + timeout
    while pending:
        session.query('dau_metadata_flush', 'SYSTEM FLUSH LOGS')
        batch = sorted(pending)
        for start in range(0, len(batch), 400):
            rows, identity = session.rows('dau_metadata_exact_inserts',
                "SELECT log_comment,count() AS n,sum(written_rows) AS written FROM system.query_log WHERE type='QueryFinish' "
                "AND query_kind='Insert' AND has(tables,'web10.logs') AND log_comment IN ("
                + ','.join(map(q, batch[start:start+400])) + ') GROUP BY log_comment')
            native_finish(session, identity)
            for row in rows:
                if int(row['n']) != 1 or int(row['written']) != 1 or row['log_comment'] not in pending:
                    raise ValueError('missing or ambiguous timed metadata insert')
                pending.remove(row['log_comment'])
                verified.append(row['log_comment'])
        if not pending or monotonic() >= until:
            break
        sleep(1)
    save(output / 'api-metadata-native.json', dict(expected=len(ids), verified=len(verified), pending=len(pending)))
    if pending:
        raise ValueError('metadata writer did not preserve every timed observation')
