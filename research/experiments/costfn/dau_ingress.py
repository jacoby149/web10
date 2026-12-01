"""Content-free ingress observations for the isolated Atlanta replay."""
from collections import Counter
import json
from time import monotonic_ns


EVENTS = frozenset({
    'connection.connect_tcp.started', 'connection.connect_tcp.complete',
    'http11.send_request_headers.started', 'http11.send_request_headers.complete',
    'http11.send_request_body.complete', 'http11.receive_response_headers.complete',
})


def client_trace(row, port):
    events = row['ingress'] = dict(dispatch=monotonic_ns(), port=port)

    async def trace(name, _info):
        # httpcore's info can contain private headers, request and stream objects.
        if name in EVENTS:
            events.setdefault(name, monotonic_ns())

    return trace


def protocol_class():
    from uvicorn.protocols.http.auto import AutoHTTPProtocol
    from uvicorn.protocols.http.httptools_impl import HttpToolsProtocol

    if AutoHTTPProtocol is not HttpToolsProtocol:
        raise ValueError('ingress probe requires the unchanged httptools auto backend')

    class ObservedHTTP(HttpToolsProtocol):
        def on_headers_complete(self):
            # Same parser and request scheduling as the control; stamp the
            # scope before the event loop can enter the ASGI application.
            self.scope['dau_ingress_headers_ns'] = monotonic_ns()
            super().on_headers_complete()

    return ObservedHTTP


def location(client, server, at):
    def seen(events, key):
        return events.get(key, at + 1) <= at

    if seen(client, 'done'):
        return 'http_client_done'
    if seen(server, 'finished'):
        return 'after_handler_before_client_done'
    if seen(server, 'entered'):
        return 'inside_handler_trace'
    if seen(server, 'asgi'):
        return 'asgi_before_handler_trace'
    if seen(server, 'headers'):
        return 'parsed_headers_before_asgi'
    if seen(client, 'http11.send_request_headers.started'):
        return 'sending_or_before_server_header_parse'
    if seen(client, 'connection.connect_tcp.started') and not seen(client, 'connection.connect_tcp.complete'):
        return 'tcp_connect'
    if seen(client, 'dispatch'):
        return 'client_before_wire'  # includes serialization, scheduling and pool work
    return 'http_call_not_started'


def distributions(traces):
    spans = {key: [] for key in ('dispatch_to_first_transport_event', 'send_start_to_headers_parsed',
        'headers_parsed_to_asgi', 'asgi_to_handler_trace', 'tcp_connect')}
    for trace in traces.values():
        client, server = trace['client'], trace['server']
        sending = client['http11.send_request_headers.started']
        connecting = client.get('connection.connect_tcp.started')
        spans['dispatch_to_first_transport_event'].append((sending if connecting is None else connecting) - client['dispatch'])
        if connecting is not None:
            spans['tcp_connect'].append(client['connection.connect_tcp.complete'] - connecting)
        spans['send_start_to_headers_parsed'].append(server['headers'] - sending)
        spans['headers_parsed_to_asgi'].append(server['asgi'] - server['headers'])
        spans['asgi_to_handler_trace'].append(server['entered'] - server['asgi'])
    result = {}
    for key, values in spans.items():
        if values:
            values.sort()
            result[key] = dict(n=len(values), **{f'p{p}_ms': values[(len(values) * p + 99) // 100 - 1] / 1e6
                for p in (50, 95, 99, 100)})
    return result


def bank(output, client_rows, server_rows, clock):
    from arm_f_native import save

    phase = 'CAL-BURST'
    at = clock['decision']
    clients = {row['request_id']: row['ingress'] for row in client_rows if 'ingress' in row}
    if len(clients) != sum('ingress' in row for row in client_rows):
        raise ValueError('duplicate client ingress ID')
    feeds = {}
    for path in (output / 'responses').glob(f'{phase}-*.json'):
        row = json.loads(path.read_bytes())
        feeds[row['slot']] = row['request_ids']
    request_counts, feed_counts, pending, traces = Counter(), Counter(), [], {}
    for line in (output / 'reads.jsonl').read_text().splitlines():
        row = json.loads(line)
        if row['phase'] != phase or row['offered_s'] is None:
            continue
        ids = feeds.pop(row['slot'])
        outstanding = clock['start'] + round(row['finished_s'] * 1e9) > at
        active = []
        for key in ids:
            client, server = clients[key], server_rows[key]
            ingress = server['ingress']
            server = dict(**ingress, entered=server['entered'], finished=server['finished'])
            if (key in traces or server_rows[key]['phase'] != phase or not client['dispatch'] <= client['http11.send_request_headers.started']
                    <= server['headers'] <= server['asgi'] <= server['entered'] <= server['finished']
                    or not server['headers'] <= client['done']):
                raise ValueError('invalid or duplicate joined ingress trace')
            traces[key] = dict(client=client, server=server)
            if outstanding:
                where = location(client, server, at)
                if where not in ('http_call_not_started', 'http_client_done'):
                    active.append(where)
        if outstanding:
            request_counts.update(active)
            # One bucket per feed; preserve overlap rather than picking a cause.
            label = '+'.join(sorted(set(active))) or 'between_calls_or_after_http'
            feed_counts[label] += 1
            pending.append(dict(slot=row['slot'], active=active, request_ids=ids))
    if feeds or set(traces) != set(clients) or len(pending) != clock['burst_outstanding']:
        raise ValueError('ingress ledger does not reconcile to the burst drain decision')
    save(output / 'ingress-ledger-burst.json', dict(clock=clock, feeds_by_location=dict(feed_counts),
        requests_by_location=dict(request_counts), whole_burst=distributions(traces),
        outstanding=pending, request_traces=traces))


def main(args):
    import argparse
    import uvicorn

    # Keep the ordinary Uvicorn flags and the process-inventory signature.
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('app', choices=['dau_sustain_cell:application'])
    parser.add_argument('--host', choices=['0.0.0.0'], required=True)
    parser.add_argument('--port', type=int, required=True)
    parser.add_argument('--workers', type=int, choices=[1], required=True)
    parser.add_argument('--no-access-log', action='store_true', required=True)
    flags = parser.parse_args(args)
    uvicorn.run(flags.app, host=flags.host, port=flags.port, workers=flags.workers,
        access_log=False, http=protocol_class())


if __name__ == '__main__':
    import sys

    main(sys.argv[1:])
