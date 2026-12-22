#!/usr/bin/env python3
"""Start KPA Electrochemistry: a local web server for app/ (this computer only) and the browser.

Usage: python run.py [--port N] [--no-browser]
Stop with the Quit button in the app, Ctrl+C, or by closing this window. Needs Python 3.8+; no packages, no internet.
"""
import argparse
import sys
import threading
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

APP = Path(__file__).resolve().parent / "app"
CSP = ("default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; "
       "base-uri 'none'; form-action 'none'; frame-ancestors 'none'")


class Handler(SimpleHTTPRequestHandler):
    # Keep connections open for the next file: one socket per file can exhaust Windows, and a missing script leaves a blank page.
    protocol_version = "HTTP/1.1"
    disable_nagle_algorithm = True
    # Set here because Windows may map .mjs/.js to text/plain, and browsers then refuse to run modules.
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".html": "text/html; charset=utf-8",
                      ".mjs": "text/javascript; charset=utf-8", ".js": "text/javascript; charset=utf-8",
                      ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
                      ".mpt": "application/octet-stream", ".csv": "application/octet-stream"}

    def _local(self):
        """Only answer requests addressed to this computer (blocks DNS rebinding from other web pages)."""
        port = self.server.server_address[1]
        if self.headers.get("Host") in (f"127.0.0.1:{port}", f"localhost:{port}"):
            return True
        self.send_error(403)
        return False

    def do_GET(self):
        if self._local():
            super().do_GET()

    def do_HEAD(self):
        if self._local():
            super().do_HEAD()

    def do_POST(self):
        if not self._local():
            return
        # Another web page cannot send this header here without a CORS permission we never give.
        if self.path != "/quit" or self.headers.get("X-KPA-Quit") != "1":
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Length", "0")
        self.end_headers()
        threading.Thread(target=self.server.shutdown, daemon=True).start()

    def list_directory(self, path):
        self.send_error(404)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def log_message(self, *args):
        pass


class Server(ThreadingHTTPServer):
    # The page loads about 50 files at once. With Python's default of 5 waiting connections Windows refuses some of them.
    request_queue_size = 128
    daemon_threads = True
    # On Windows, address reuse would let two copies of the app listen on the same port.
    allow_reuse_address = sys.platform != "win32"


def make_server(port):
    handler = partial(Handler, directory=str(APP))
    try:
        return Server(("127.0.0.1", port), handler)
    except OSError:
        if port == 0:
            raise
        print(f"Port {port} is busy; using a free one.")
        return Server(("127.0.0.1", 0), handler)


def main():
    ap = argparse.ArgumentParser(description="KPA Electrochemistry (local app)")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--no-browser", action="store_true", help="do not open the browser")
    args = ap.parse_args()
    if not (APP / "index.html").is_file():
        sys.exit(f"app/index.html not found next to {Path(__file__).name}: copy the whole folder, not only this file.")
    server = make_server(args.port)
    url = f"http://127.0.0.1:{server.server_address[1]}/"
    print(f"KPA Electrochemistry: {url}\nKeep this window open while you work. Stop: Quit in the app, or Ctrl+C here.", flush=True)
    if not args.no_browser:
        threading.Timer(0.3, webbrowser.open, [url]).start()
    try:
        server.serve_forever(poll_interval=0.2)
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    print("Stopped.", flush=True)


if __name__ == "__main__":
    main()
