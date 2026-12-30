"""Bogdy catalog, split downloads, recovery, and repair checks without running engine code.

Windows: python -B victory_release.py [--live]
The optional network check only reads the upstream catalog and its SHA-256.
"""
import argparse
import copy
import hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import zipfile


ROOT = Path(__file__).resolve().parents[3]
HOST = 'https://victorybogdy.xyz/git/victory-bogdy/victory-bogdy/releases/download/'
PIN = '658af11608a08081d857fa0986de5eb59aca0ca368271a7c3b38da9e4c8495ac'
FIXTURE = r'''
namespace LarpZhLauncher {
    static class NetworkProxy {
        public static System.Net.HttpWebRequest Create(string url) {
            if (!url.StartsWith("__HOST__", System.StringComparison.Ordinal))
                throw new System.Exception("Unexpected source");
            string local = System.Environment.GetEnvironmentVariable("BOGDY_TEST_URL");
            if (!string.IsNullOrEmpty(local)) url = local + url.Substring("__HOST__".Length);
            var req = (System.Net.HttpWebRequest)System.Net.WebRequest.Create(url);
            req.UserAgent = "larp-launcher/catalog-test";
            if (!string.IsNullOrEmpty(local)) req.Proxy = null;
            return req;
        }
    }
    static class Updater {
        public static string Hash(string path) {
            using (var sha = System.Security.Cryptography.SHA256.Create())
            using (var input = System.IO.File.OpenRead(path))
                return System.BitConverter.ToString(sha.ComputeHash(input)).Replace("-", "").ToLowerInvariant();
        }
        // The mock package contains only data. No downloaded script or engine is launched.
        public static void VerifyPe(string file) {
            if (System.IO.File.ReadAllText(file) != "mock-exe") throw new System.Exception("Bad test payload");
        }
    }
    static class MainClass {
        static int Main(string[] args) {
            System.Net.ServicePointManager.SecurityProtocol |= System.Net.SecurityProtocolType.Tls12;
            try {
                if (!VictoryRuntime.IsNewer("v3.4.1", "v2.7.0") || VictoryRuntime.IsNewer("v3.4.1", "v3.4.1") ||
                    VictoryRuntime.IsNewer("v3.4.1", "v4.0.0") || VictoryRuntime.IsNewer("v3.4.1", "v4.0.0-deluxe"))
                    throw new System.Exception("Bad version ordering");
                var v = args.Length > 0 ? VictoryRuntime.Install(args[0], null) : VictoryRuntime.LatestEngine();
                System.Console.WriteLine(v.Tag + " " + v.MinLauncher + " " + v.PartNames.Count + " " + v.ZipSha);
                return 0;
            } catch (System.Exception e) {
                System.Console.Error.WriteLine(e.GetType().Name + ": " + e.Message);
                return 1;
            }
        }
    }
}
'''.replace('__HOST__', HOST)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def engine(tag, payload):
    name = 'victory-bogdy-' + tag + '-windows-x64-x86-64-v3.zip'
    return {'tag': tag, 'zip_name': name, 'zip_size': len(payload), 'zip_sha256': sha(payload),
            'min_launcher': '2.11.0', 'parts': [{'name': name + '.001', 'size': len(payload), 'sha256': sha(payload)}]}


class Endpoint(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        server = self.server
        if self.path == '/engine-catalog/catalog.json':
            data = server.catalog
        elif self.path == '/engine-catalog/catalog.json.sha256':
            data = (sha(server.catalog) + '  catalog.json\n').encode()
        elif self.path in server.assets:
            server.requests.append(self.path)
            data = server.assets[self.path]
            if server.interrupt:
                server.interrupt = False
                self.send_response(200)
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                self.wfile.write(data[:64])
                return
            if self.headers.get('Range'):
                assert self.headers['Range'] == f'bytes=64-{len(data)-1}'
                server.resumed = True
                self.send_response(206)
                self.send_header('Content-Range', f'bytes 64-{len(data)-1}/{len(data)}')
                self.send_header('Content-Length', str(len(data)-64))
                self.end_headers()
                self.wfile.write(data[64:])
                return
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def check(temp, live):
    compiler = Path(os.environ['WINDIR']) / 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    source = temp / 'fixture.cs'
    source.write_text(FIXTURE, encoding='utf-8')
    exe = temp / 'victory-test.exe'
    subprocess.run([str(compiler), '/nologo', '/codepage:65001', '/out:' + str(exe),
                    '/r:System.Web.Extensions.dll', '/r:System.IO.Compression.dll',
                    '/r:System.IO.Compression.FileSystem.dll', str(ROOT / 'VictoryRuntime.cs'), str(source)],
                   cwd=temp, check=True)
    env = dict(os.environ)
    env.pop('BOGDY_TEST_URL', None)
    if live:
        result = subprocess.run([str(exe)], cwd=temp, env=env, check=True, capture_output=True, timeout=220)
        print('PASS live', result.stdout.decode('ascii').strip(), flush=True)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as archive:
        for name in ('scripts/PLAY_AMD.ps1', 'scripts/default-settings.ini', 'scripts/first-settings.ps1',
                     'D3D12/D3D12Core.dll', 'SDL3.dll', 'deluxe.json', 'victory-amd.exe'):
            archive.writestr(name, 'mock-exe')
    data = buf.getvalue()
    valid = engine('v3.4.2', data)
    with ThreadingHTTPServer(('127.0.0.1', 0), Endpoint) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        env['BOGDY_TEST_URL'] = 'http://127.0.0.1:' + str(server.server_port) + '/'
        cache = temp / 'local/GBTGame/Launcher/runtime-cache/victory'
        env['LOCALAPPDATA'] = str(temp / 'local')
        chunks = [data[k * len(data) // 4 : (k + 1) * len(data) // 4] for k in range(4)]
        valid['parts'] = [{'name': valid['zip_name'] + f'.{k + 1:03d}', 'size': len(chunk), 'sha256': sha(chunk)}
                          for k, chunk in enumerate(chunks)]
        server.assets = {'/v3.4.2/' + part['name']: chunk for part, chunk in zip(valid['parts'], chunks)}
        server.requests = []
        server.interrupt = False
        server.resumed = False

        def run(rows, ok, target=None):
            server.catalog = json.dumps({'schema': 1, 'engines': rows}).encode()
            command = [str(exe)] + ([str(target)] if target else [])
            result = subprocess.run(command, cwd=temp, env=env, capture_output=True, timeout=28)
            assert (result.returncode == 0) == ok, (result.stdout, result.stderr)
            return result.stdout.decode('ascii').strip()

        pinned = engine('v3.4.1', data)
        run([pinned], False)
        pinned['zip_sha256'] = PIN
        assert run([pinned], True) == 'v3.4.1 2.11.0 1 ' + PIN
        for change in ({'zip_size': 0}, {'min_launcher': '2.12.0'}, {'zip_sha256': ''}, {'draft': True},
                       {'parts': [{**valid['parts'][0], 'name': '../bad'}]}):
            run([{**valid, **change}], False)
        run([engine('v3.3.0', data)], False)
        other = [engine(v, data) for v in ('launcher-v9.0.0', 'v99.0.0-nvidia', 'v9.0.0-deluxe')]
        other.append({**engine('v99.0.0', data), 'prerelease': True})
        assert run([*other, valid], True).startswith('v3.4.2 ')
        print('PASS catalog pin, minimum launcher, AMD stable selection and malformed entries')
        root = temp / 'Larp-Victory'
        root.mkdir()
        marker = root / '.gbt-victory-version'
        marker.write_text('v4.0.0')
        old = root / 'user-mod'
        old.write_text('keep')
        run([valid], False, root)
        assert old.read_text() == 'keep' and marker.read_text() == 'v4.0.0'
        marker.write_text('v2.7.0')
        # Treat a full or inaccessible cache as optional.
        cache.parent.mkdir(parents=True)
        cache.write_bytes(b'unavailable')
        broken = copy.deepcopy(valid)
        broken['parts'][0]['sha256'] = '0' * 64
        run([broken], False, root)
        run([{**valid, 'zip_sha256': '0' * 64}], False, root)
        assert old.read_text() == 'keep'
        run([valid], True, temp / 'uncached-install')
        assert cache.read_bytes() == b'unavailable'
        cache.unlink()
        cache.mkdir()
        imported = cache / valid['parts'][0]['name']
        imported.write_bytes(chunks[0])
        server.requests.clear()
        server.interrupt = True
        run([valid], True, root)
        assert server.resumed
        backup, = temp.glob('Larp-Victory.previous-*')
        assert (backup / 'user-mod').read_text() == 'keep'
        assert marker.read_text() == 'v3.4.2' and not old.exists()
        print('PASS downgrade guard, corrupt part/ZIP rejection, Range recovery, backup and activation')
        assert len(server.requests) == 4 and all(not url.endswith('.001') for url in server.requests)
        assert all((cache / (sha(c) + '.verified')).read_bytes() == c for c in chunks)
        imported.unlink()
        server.requests.clear()
        run([valid], True, temp / 'cached-install')
        assert not server.requests
        # Same-sized corruption requires this part only, and cannot activate corrupt bytes.
        (cache / (sha(chunks[2]) + '.verified')).write_bytes(b'0' * len(chunks[2]))
        run([valid], True, temp / 'repaired-install')
        assert len(server.requests) == 1 and server.requests[0].endswith('.003')
        assert (cache / (sha(chunks[2]) + '.verified')).read_bytes() == chunks[2]
        assert not list(cache.glob('*.tmp'))
        print('PASS four verified parts, manual import, offline reuse, corrupt cache and unwritable cache fallback')
        server.shutdown()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--live', action='store_true')
    with tempfile.TemporaryDirectory(prefix='victory-release-') as path:
        check(Path(path), parser.parse_args().live)
