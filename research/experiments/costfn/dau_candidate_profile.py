"""Exact native statement accounting for the initial-candidate comparison."""
from datetime import UTC, datetime
import hashlib
import json

from arm_f_native import save
from dau_sustain_native_audit import native_finishes


def profile(http, sample, label):
    import dau_windowed_verify as windowed

    all_rows = []
    for index, request in enumerate(sample['request_ids']):
        path = http.root / 'F-stages' / (request + '.jsonl')
        rows = [json.loads(line) for line in path.read_text().splitlines()]
        if not rows or any(row['request_id'] != request or row['success'] is not True for row in rows):
            raise ValueError('missing or failed request-scoped candidate evidence')
        all_rows.extend(dict(row, http_request_index=index) for row in rows)
    native = native_finishes(http.session, [row['query_id'] for row in all_rows])
    for row in all_rows:
        evidence = native[row['query_id']]
        row.update({key: int(evidence[key]) for key in ('read_rows', 'read_bytes', 'query_duration_ms', 'memory_usage')})
    candidates = [row for row in all_rows if row['stage'] in ('candidates', 'candidate_batch_initial')]
    main = http.observation(sample['request_ids'][0])
    value = dict(label=label, observed_utc=datetime.now(UTC).isoformat(),
        source=http.session.operation['hybrid_k20_source_commit'], complete_http_ms=sample['elapsed_ms'],
        main_handler_wall_ms=main.get('phases_ms'), initial_batches=main.get('dau_initial_candidate_batches', []),
        page_sha256=hashlib.sha256(json.dumps(windowed.payload(sample), sort_keys=True).encode()).hexdigest(),
        statements=all_rows, complete_calls=len(all_rows), candidate_calls=len(candidates),
        candidate_rows=sum(row['read_rows'] for row in candidates),
        candidate_bytes=sum(row['read_bytes'] for row in candidates),
        candidate_driver_ms=sum(row['driver_query_ms'] for row in candidates),
        candidate_peak_statement_bytes=max((row['memory_usage'] for row in candidates), default=0))
    save(http.output / (label + '-candidate-profile.json'), value)
    return value
