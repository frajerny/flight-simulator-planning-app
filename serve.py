"""Runs the preview: serves the page and keeps the offline model running beside it.
Everything stays on this computer. usage: python serve.py"""
import ctypes, http.server, os, subprocess, sys, urllib.error, urllib.request
from ctypes import wintypes as w

HERE = os.path.dirname(os.path.abspath(__file__))
PORT, LLM = 8765, 8766
FILES = {'/': 'index.html', '/index.html': 'index.html', '/brain.js': 'brain.js', '/llm.js': 'llm.js', '/data.js': 'data.js', '/routes.js': 'routes.js'}
MIME = {'html': 'text/html; charset=utf-8', 'js': 'text/javascript; charset=utf-8'}


def tie_to_us(proc):
    """Windows ends the model together with this script, even if the script is killed."""
    class Basic(ctypes.Structure):
        _fields_ = [('a', ctypes.c_int64), ('b', ctypes.c_int64), ('LimitFlags', w.DWORD), ('c', ctypes.c_size_t), ('d', ctypes.c_size_t),
                    ('e', w.DWORD), ('f', ctypes.c_size_t), ('g', w.DWORD), ('h', w.DWORD)]

    class Ext(ctypes.Structure):
        _fields_ = [('Basic', Basic), ('io', ctypes.c_uint64 * 6), ('m', ctypes.c_size_t * 4)]
    k = ctypes.WinDLL('kernel32', use_last_error=True)
    k.CreateJobObjectW.restype = w.HANDLE
    k.SetInformationJobObject.argtypes = [w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD]
    k.AssignProcessToJobObject.argtypes = [w.HANDLE, w.HANDLE]
    job = k.CreateJobObjectW(None, None)
    info = Ext()
    info.Basic.LimitFlags = 0x2000  # kill on job close
    if not (job and k.SetInformationJobObject(job, 9, ctypes.byref(info), ctypes.sizeof(info)) and k.AssignProcessToJobObject(job, int(proc._handle))):
        print('warning: the model may keep running after this script ends', flush=True)
    return job


class H(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def reply(self, code, body, mime='application/json'):
        self.send_response(code)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def ours(self):  # refuse other websites reaching in through the browser
        o = self.headers.get('Origin')
        hosts = ('localhost:%d' % PORT, '127.0.0.1:%d' % PORT)
        return self.headers.get('Host') in hosts and (o is None or o in ['http://' + h for h in hosts])

    def model(self, path, body=None):
        try:
            q = urllib.request.Request('http://127.0.0.1:%d%s' % (LLM, path), body, {'Content-Type': 'application/json'})
            with urllib.request.urlopen(q, timeout=60) as r:
                self.reply(r.status, r.read())
        except urllib.error.HTTPError as e:
            self.reply(e.code, e.read())
        except OSError:
            self.reply(503, b'{"error":"model not running"}')

    def do_GET(self):
        p = self.path.split('?')[0]
        if not self.ours():
            return self.reply(403, b'{}')
        if p == '/llm/health':
            return self.model('/health')
        if p not in FILES:
            return self.reply(404, b'{}')
        with open(os.path.join(HERE, FILES[p]), 'rb') as f:
            self.reply(200, f.read(), MIME[FILES[p].rsplit('.', 1)[1]])

    def do_POST(self):
        n = int(self.headers.get('Content-Length') or 0)
        if not self.ours() or self.path != '/llm/chat' or n > 100000:
            self.close_connection = True
            return self.reply(403, b'{}')
        self.model('/v1/chat/completions', self.rfile.read(n))

    def log_message(self, *a):
        pass


if __name__ == '__main__':
    web = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), H)
    exe, gguf = os.path.join(HERE, 'engine', 'llama-server.exe'), os.path.join(HERE, 'models', 'Qwen3.5-2B-Q4_K_M.gguf')
    if os.path.exists(exe) and os.path.exists(gguf):
        log = open(os.path.join(HERE, 'engine', 'model.log'), 'w')
        p = subprocess.Popen([exe, '-m', gguf, '--host', '127.0.0.1', '--port', str(LLM), '-c', '4096', '-np', '1', '-t', '8',
                              '--offline', '--no-webui', '--reasoning-budget', '0', '--cors-origins', 'localhost'],
                             stdout=log, stderr=log, creationflags=subprocess.CREATE_NO_WINDOW)
        job = tie_to_us(p)
    else:
        print('no model found, the chat will use its built-in rules', flush=True)
    print('http://localhost:%d' % PORT, flush=True)
    web.serve_forever()
