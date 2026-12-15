"""Tiny static server for the segmentation lab (prototype, not part of the product).

Serves only /lab/seg-lab/ and /js/ from the repository root, so nothing else in the repo (data/, server/, tokens) is reachable.
Run from anywhere:  python lab/seg-lab/serve.py [port]
It binds to all interfaces so a phone on the same Wi-Fi or Tailscale network can open it.
"""
import http.server
import json
import os
import re
import socketserver
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
ALLOWED = ('/lab/seg-lab/', '/js/')
RESULTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'results', 'results.jsonl')   # benchmark results posted by the page
MIME = {'.wasm': 'application/wasm', '.mjs': 'text/javascript', '.js': 'text/javascript', '.onnx': 'application/octet-stream', '.json': 'application/json'}


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, **MIME}

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def do_GET(self):
        path = self.path.split('?', 1)[0]
        if path == '/':
            self.send_response(302)
            self.send_header('Location', '/lab/seg-lab/')
            self.end_headers()
            return
        if not path.startswith(ALLOWED) or '..' in path:
            self.send_error(404)
            return
        super().do_GET()

    def do_POST(self):
        # The pages post benchmark results, model suggestions and your tags here. Fixed paths, small bodies, validated ids.
        path = self.path.split('?', 1)[0]
        length = int(self.headers.get('Content-Length') or 0)
        if path not in ('/lab/seg-lab/results', '/lab/seg-lab/suggest', '/lab/seg-lab/tags'):
            self.send_error(404)
            return
        if length <= 0 or length > 200000:
            self.send_error(413)
            return
        try:
            rec = json.loads(self.rfile.read(length))
        except ValueError:
            self.send_error(400)
            return
        if path.endswith('/results'):
            with open(RESULTS, 'a', encoding='utf-8') as f:
                f.write(json.dumps(rec) + '\n')
        elif not self.save_by_id(path.rsplit('/', 1)[1], rec):
            self.send_error(400)
            return
        self.send_response(204)
        self.end_headers()

    @staticmethod
    def save_by_id(kind, rec):
        """Write results/<kind>/<id>.json for a pano id made only of lowercase letters, digits and underscores."""
        pid = rec.get('id') if isinstance(rec, dict) else None
        if not isinstance(pid, str) or not re.fullmatch(r'[a-z0-9_]{1,60}', pid):
            return False
        folder = os.path.join(os.path.dirname(RESULTS), kind)
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, pid + '.json'), 'w', encoding='utf-8') as f:
            json.dump(rec, f)
        return True

    def end_headers(self):
        # Cross-origin isolation lets onnxruntime use several threads where the browser allows it (secure contexts only).
        self.send_header('Cross-Origin-Opener-Policy', 'same-origin')
        self.send_header('Cross-Origin-Embedder-Policy', 'require-corp')
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8816
    print('Segmentation lab on http://0.0.0.0:%d/lab/seg-lab/' % port, flush=True)
    Server(('0.0.0.0', port), Handler).serve_forever()
