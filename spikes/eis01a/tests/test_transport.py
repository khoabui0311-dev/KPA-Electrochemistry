import hashlib
import http.client
import json
from pathlib import Path
import sys
import threading
import unittest
from unittest.mock import patch
from urllib.request import urlopen
from urllib.error import HTTPError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import server


class TransportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = server.make_server(0)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.port = cls.server.server_address[1]
        cls.base = f'http://127.0.0.1:{cls.port}'

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown(); cls.server.server_close(); cls.thread.join(3)

    def get(self, route):
        with urlopen(self.base + route, timeout=3) as r:
            return r.status, r.headers, r.read()

    def test_loopback_and_health(self):
        self.assertEqual(self.server.server_address[0], '127.0.0.1')
        code, h, body = self.get('/api/health')
        self.assertEqual(code, 200)
        self.assertEqual(json.loads(body), {'status':'ok','mode':'synthetic-spike'})
        self.assertEqual(h['Cache-Control'], 'no-store')
        self.assertIn("connect-src 'self'", h['Content-Security-Policy'])

    def test_static_assets_exact(self):
        for path, (name, mime) in server.ROUTES.items():
            with self.subTest(path=path):
                status, headers, body = self.get(path)
                self.assertEqual(status, 200)
                self.assertEqual(body, (server.HERE / 'web' / name).read_bytes())
                self.assertEqual(headers['Content-Type'], mime)
                self.assertEqual(headers['X-Content-Type-Options'], 'nosniff')

    def test_fixture_pinned_exact_rows(self):
        original = server.FIXTURE.read_bytes()
        expected = json.loads(original)
        code, _, body = self.get('/api/mock-workbook')
        self.assertEqual(code, 200)
        payload = json.loads(body)
        self.assertEqual(payload['fixture_blob'], 'a0d27bffe36c4b853546aac18fbbf908e16d0c98')
        self.assertEqual(payload['source'], 'synthetic-only')
        self.assertEqual([d['id'] for d in payload['datasets']], ['F05','F01'])
        for dataset in payload['datasets']:
            self.assertEqual(dataset['rows'], next(c['rows'] for c in expected['cases'] if c['id'] == dataset['id']))
        f01 = payload['datasets'][1]['rows']
        self.assertEqual([r['f_Hz'] for r in f01], [100,1,10,10])
        self.assertNotEqual(f01[2]['row_id'], f01[3]['row_id'])
        self.assertEqual(server.FIXTURE.read_bytes(), original)
        self.assertEqual(self.get('/api/mock-workbook')[2], body)

    def test_fixture_changed_fails_closed(self):
        with patch.object(server, 'FIXTURE_BLOB', 'wrong'):
            with self.assertRaises(HTTPError) as err:
                self.get('/api/mock-workbook')
            self.assertEqual(err.exception.code, 503)

    def test_nonloopback_host_rejected(self):
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=3)
        try:
            connection.request('GET', '/api/mock-workbook', headers={'Host':'evil.example'})
            response = connection.getresponse(); self.assertEqual(response.status, 403); response.read()
        finally: connection.close()

    def test_traversal_and_private_routes_denied(self):
        for route in ['/../server.py','/fixtures/spec/eis_v01_known_answers.json','/api/mock-workbook?other=1','/%2e%2e/server.py','/not-found']:
            with self.subTest(route=route), self.assertRaises(HTTPError) as err:
                self.get(route)
            self.assertEqual(err.exception.code, 404)

    def test_mutation_denied(self):
        connection = http.client.HTTPConnection('127.0.0.1', self.port, timeout=3)
        try:
            connection.request('POST','/api/mock-workbook', body=b'{}')
            response = connection.getresponse(); self.assertEqual(response.status, 405); response.read()
        finally: connection.close()

    def test_html_script_and_styles_same_origin(self):
        html = (server.HERE / 'web/index.html').read_text()
        self.assertIn('src="/app.mjs"', html); self.assertIn('href="/style.css"', html)
        self.assertNotRegex(html, r'(?:src|href)=[\"\']https?://')


if __name__ == '__main__': unittest.main()
