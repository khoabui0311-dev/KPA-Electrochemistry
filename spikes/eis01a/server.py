"""Disposable localhost-only UI/mocked-fixture transport; not a production server."""
from __future__ import annotations

import argparse
import hashlib
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import webbrowser

HERE = Path(__file__).resolve().parent
FIXTURE = HERE.parents[1] / 'fixtures/spec/eis_v01_known_answers.json'
FIXTURE_BLOB = 'a0d27bffe36c4b853546aac18fbbf908e16d0c98'
ROUTES = {
    '/': ('index.html', 'text/html; charset=utf-8'),
    '/style.css': ('style.css', 'text/css; charset=utf-8'),
    '/app.mjs': ('app.mjs', 'text/javascript; charset=utf-8'),
    '/state.mjs': ('state.mjs', 'text/javascript; charset=utf-8'),
    '/preview.svg': ('preview.svg', 'image/svg+xml'),
}


def mock_payload():
    raw = FIXTURE.read_bytes()
    blob = hashlib.sha1(f'blob {len(raw)}\0'.encode() + raw, usedforsecurity=False).hexdigest()
    if blob != FIXTURE_BLOB:
        raise ValueError('Pinned synthetic fixture blob changed; stop the spike.')
    reference = json.loads(raw)
    datasets = []
    labels = {'F05': 'Ideal RC spectrum', 'F01': 'Repeated-frequency resistor'}
    for key in ('F05', 'F01'):
        case = next(c for c in reference['cases'] if c['id'] == key)
        datasets.append({'id': key, 'name': labels[key], 'rows': case['rows'],
                         'preview': '/preview.svg' if key == 'F05' else None})
    return {'schema': 'eis01a.mock.v1', 'source': 'synthetic-only',
            'fixture_blob': blob, 'datasets': datasets}


class Handler(BaseHTTPRequestHandler):
    def respond(self, status, content_type, body):
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        policy = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
        if content_type == 'image/svg+xml':
            # Trusted static generated asset uses inline presentation styles; no scripts/network.
            policy = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"
        self.send_header('Content-Security-Policy', policy)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def reply_json(self, status, value):
        self.respond(status, 'application/json; charset=utf-8', json.dumps(value, allow_nan=False).encode())

    def valid_host(self):
        host = self.headers.get('Host', '')
        port = self.server.server_address[1]
        return host in {f'127.0.0.1:{port}', f'localhost:{port}'}

    def do_GET(self):
        if not self.valid_host():
            return self.reply_json(403, {'error': 'Loopback host required'})
        if self.path == '/api/health':
            return self.reply_json(200, {'status': 'ok', 'mode': 'synthetic-spike'})
        if self.path == '/api/mock-workbook':
            try:
                return self.reply_json(200, mock_payload())
            except (OSError, ValueError, KeyError, StopIteration):
                return self.reply_json(503, {'error': 'Pinned synthetic fixture unavailable or changed'})
        if self.path in ROUTES:
            name, mime = ROUTES[self.path]
            return self.respond(200, mime, (HERE / 'web' / name).read_bytes())
        return self.reply_json(404, {'error': 'Unknown spike route'})

    def do_HEAD(self):
        self.do_GET()

    def do_POST(self):
        self.reply_json(405, {'error': 'Read-only mock; no mutations'})


def make_server(port=0):
    return ThreadingHTTPServer(('127.0.0.1', port), Handler)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=0, help='0 selects a free loopback port')
    parser.add_argument('--no-open', action='store_true', help='Do not launch system browser')
    args = parser.parse_args()
    with make_server(args.port) as server:
        url = f'http://127.0.0.1:{server.server_address[1]}/'
        print(f'EIS Studio architecture spike: {url}', flush=True)
        if not args.no_open:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
