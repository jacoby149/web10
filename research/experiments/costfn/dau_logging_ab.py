"""Fixed runner-independent acceptance for a same-guest DAU logging A/B."""
import argparse
import json
import math
from pathlib import Path


OFFERED = {'CAL': (348, 120), 'CAL-BURST': (900, 60)}
CHECKPOINTS = (0, 3, 10, 20, 30)
REQUIRED_GATES = ('exact_ordered_parity', 'exact_http_receipts', 'exact_native_log_inserts', 'zero_reader_delivery_writes')


def summarize_reads(rows):
    results = {}
    if any(row['phase'] not in OFFERED for row in rows):
        raise ValueError('logging A/B measures only the fixed calibration')
    for phase, (expected, end) in OFFERED.items():
        batch = [row for row in rows if row['phase'] == phase]
        if len(batch) != expected or len({row['slot'] for row in batch}) != expected:
            raise ValueError(f'{phase}: missing or duplicate feed')
        times = []
        for row in batch:
            offer, finished = row['offered_s'], row['finished_s']
            if (row['error_class'] is not None or offer is None or not math.isfinite(offer)
                    or not math.isfinite(finished) or not 0 <= offer < end or offer > finished):
                raise ValueError(f'{phase}: invalid offer or failed response')
            times.append(finished)
        results[phase] = dict(completed_in_window=sum(t <= end for t in times),
            outstanding={str(cutoff): sum(t > end + cutoff for t in times) for cutoff in CHECKPOINTS},
            last_finish_after_end_s=max(times) - end)
    return results


def compare(control, treatment):
    if (control['arm'], treatment['arm']) != ('inline', 'writer') or control['binding'] != treatment['binding']:
        raise ValueError('exact same-guest source, data, and workload binding required')
    binding = control['binding']
    if not all(binding.get(key) for key in ('host', 'source_sha256', 'sealed_export_sha256', 'workload_sha256', 'serving')):
        raise ValueError('incomplete paired experiment binding')
    for arm in (control, treatment):
        if not all(arm['gates'].get(key) is True for key in REQUIRED_GATES):
            raise ValueError('parity or native receipt acceptance failed')
        logs = arm['timed_metadata_logs']
        if (logs['accepted'], logs['written'], logs['pending'], logs['dropped'], logs['failed']) != (4992, 4992, 0, 0, 0):
            raise ValueError('logging A/B must preserve all 4,992 timed metadata rows')
    a, b = (summarize_reads(arm['reads']) for arm in (control, treatment))
    return dict(control=a, treatment=b, same_host=binding['host'],
        peak_drain_at_common_3s=b['CAL-BURST']['outstanding']['3'] == 0)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('inline', type=Path)
    parser.add_argument('writer', type=Path)
    arguments = parser.parse_args()
    print(json.dumps(compare(*(json.loads(path.read_bytes()) for path in (arguments.inline, arguments.writer))), indent=2))


if __name__ == '__main__':
    main()
