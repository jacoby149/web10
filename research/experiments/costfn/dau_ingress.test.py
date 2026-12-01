import asyncio
import socket
from time import monotonic_ns
import unittest

import httpx
import uvicorn

from dau_ingress import client_trace, direct_routes, distributions, location, protocol_class


class IngressTest(unittest.IsolatedAsyncioTestCase):
    async def test_httpcore_and_uvicorn_agree_over_a_real_keepalive_socket(self):
        server_events = []

        async def app(scope, receive, send):
            server_events.append((scope['dau_ingress_accepted_ns'], scope['dau_ingress_headers_ns'], monotonic_ns()))
            await receive()
            await send({'type': 'http.response.start', 'status': 200, 'headers': [(b'content-length', b'0')]})
            await send({'type': 'http.response.body', 'body': b''})

        with socket.socket() as listener:
            listener.bind(('127.0.0.1', 0))
            port = listener.getsockname()[1]
            config = uvicorn.Config(app, http=protocol_class(), lifespan='off', log_config=None, access_log=False)
            config.load()
            state = uvicorn.Server(config).server_state
            server = await asyncio.get_running_loop().create_server(lambda: config.http_protocol_class(
                config, state, {}), sock=listener)
            async with server, httpx.AsyncClient(trust_env=False) as client:
                rows = [{}, {}]
                for row in rows:
                    response = await client.post(f'http://127.0.0.1:{port}/', json={'secret': 'not recorded'},
                        extensions={'trace': client_trace(row, port)})
                    self.assertEqual(response.status_code, 200)
                for row, (accepted, headers, asgi) in zip(rows, server_events, strict=True):
                    event = row['ingress']
                    self.assertLessEqual(event['http11.send_request_headers.started'], headers)
                    self.assertLessEqual(accepted, headers)
                    self.assertLessEqual(headers, asgi)
                    self.assertLessEqual(asgi, event['http11.receive_response_headers.complete'])
                    self.assertNotIn('secret', repr(row))
                self.assertIn('connection.connect_tcp.started', rows[0]['ingress'])
                self.assertNotIn('connection.connect_tcp.started', rows[1]['ingress'])
                self.assertEqual(server_events[0][0], server_events[1][0])

    def test_direct_route_preserves_reader_port_and_refuses_unowned_network(self):
        info = {'Config': {'Labels': {'com.docker.compose.project': 'trial', 'com.docker.compose.service': 'api'}},
            'NetworkSettings': {'Networks': {'trial_default': {'IPAddress': '172.18.0.5'}},
                'Ports': {'81/tcp': [{'HostIp': '127.0.0.1', 'HostPort': '6101'}]}}}
        self.assertEqual(direct_routes(info, (6101,)), {6101: ('172.18.0.5', 81)})
        info['NetworkSettings']['Ports']['81/tcp'][0]['HostIp'] = '0.0.0.0'
        with self.assertRaises(ValueError):
            direct_routes(info, (6101,))

    def test_location_does_not_call_pre_wire_delay_a_pool_wait(self):
        client = {'dispatch': 10, 'connection.connect_tcp.started': 20, 'connection.connect_tcp.complete': 25,
            'http11.send_request_headers.started': 30, 'done': 90}
        server = dict(headers=40, asgi=50, entered=60, finished=80)
        self.assertEqual([location(client, server, at) for at in (9, 10, 20, 25, 30, 40, 50, 60, 80, 90)],
            ['http_call_not_started', 'client_before_wire', 'tcp_connect', 'client_before_wire',
                'sending_or_before_server_header_parse', 'parsed_headers_before_asgi', 'asgi_before_handler_trace',
                'inside_handler_trace', 'after_handler_before_client_done', 'http_client_done'])
        spans = distributions({'one': dict(client=client, server=server)})
        self.assertEqual(spans['tcp_connect']['p95_ms'], 0.000005)
        self.assertEqual(spans['headers_parsed_to_asgi']['p95_ms'], 0.000010)


if __name__ == '__main__':
    unittest.main()
