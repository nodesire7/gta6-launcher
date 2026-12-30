"""Live, opt-in Windows regression for Continued 1.1.3 -> 1.1.4 on a private desktop.

python -B tests/gbt_continued_update.py <1.1.3-win64.zip> [launcher.exe] [--proxy-port PORT]
Pass the port of a local HTTP proxy to interrupt the first checksum handshake.
The relay only handles HTTPS CONNECT. Neither TLS nor the checksum is bypassed.
"""
import argparse
import json
from contextlib import closing
from hashlib import sha256
from http.client import HTTPConnection
from pathlib import Path
import re
import select
import shutil
import socket
from socketserver import BaseRequestHandler, ThreadingTCPServer
import sys
import tempfile
import threading
import time
import urllib.request
import zipfile

import psutil
from playwright.sync_api import Error, expect, sync_playwright

UI = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(UI.parents[1] / 'launcher/tests'))
from network_proxy import take, until
from steam_desktop_ui import isolated_page, invoke


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


class InterruptHandshake(BaseRequestHandler):
    def handle(self):
        client = self.request
        client.settimeout(20)
        line = until(client, b'\r\n\r\n').split(b'\r\n')[0].split()
        if line[:2] not in ([b'CONNECT', b'git.gtahub.st:443'], [b'CONNECT', b'lucia.st:443']):
            client.sendall(b'HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n')
            return
        host = line[1].split(b':')[0].decode('ascii')
        if host == 'git.gtahub.st':
            # The install re-fetches metadata, then uses a new client for checksums.
            with self.server.guard:
                self.server.connections += 1
                attempt = self.server.connections
            if attempt == 2:
                client.sendall(b'HTTP/1.1 200 Connection Established\r\n\r\n')
                header = take(client, 5)
                assert header[0] == 22  # TLS handshake
                take(client, int.from_bytes(header[3:], 'big'))
                client.shutdown(socket.SHUT_WR)
                self.server.interrupted.set()
                print('Closed the second installation tunnel after ClientHello', flush=True)
                return
        with closing(HTTPConnection('127.0.0.1', self.server.upstream, timeout=20)) as upstream:
            upstream.set_tunnel(host, 443)
            upstream.connect()
            client.sendall(b'HTTP/1.1 200 Connection Established\r\n\r\n')
            remote = upstream.sock
            while ready := select.select([client, remote], [], [], 30)[0]:
                for source in ready:
                    try:
                        data = source.recv(65536)
                        if not data:
                            return
                        (remote if source == client else client).sendall(data)
                    except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError):
                        # Restarting the shell tears down pooled CONNECT sockets.
                        return


def debugger_url(url):
    with urllib.request.urlopen(url + '/json/version', timeout=1) as response:
        return json.load(response)['webSocketDebuggerUrl']


def check_restart(pw, url, previous, root, exe, original):
    # The previous WebView can briefly keep serving its CDP endpoint after
    # the launcher exits. Wait for the replacement browser, not just the port.
    deadline = time.monotonic() + 55
    while time.monotonic() < deadline:
        try:
            endpoint = debugger_url(url)
            if endpoint != previous:
                browser = pw.chromium.connect_over_cdp(endpoint, timeout=4000)
                break
        except (OSError, Error, ValueError):
            pass
        time.sleep(.25)
    else:
        raise AssertionError('Updated WebView did not restart')
    context = browser.contexts[0]
    page = context.pages[0] if context.pages else context.wait_for_event('page')
    expect(page.locator('#tab-Tracks')).to_be_visible(timeout=45000)
    boot = invoke(page, 'bootstrap', {})
    assert Path(boot['configPath']).resolve().is_relative_to(root / 'profile')
    assert boot['tracks']['track'] == 'vodka-continued' and boot['appVersion'] == '1.1.4'
    assert boot['config']['language'] == 'zh-CN' and not boot['config']['launch']['autoRuntimes']
    assert digest(exe) == original
    core = root / 'VODKA-CONTINUED'
    assert digest(core / 'vodka-continued.exe') == '59fa0bfb3f60358a9092093cff8f998de7a8219fa8295036833a3883dd54cbbd'
    assert digest(core / 'vodka-continued-launcher.exe') == 'cf2be710f0bd36c6b4c6b97c86d521901f72528f05a5136a32f3cb90543b7c1a'
    page.locator('#tab-Tracks').click()
    localized = core / 'vodka-continued-zh.exe'
    for _ in range(180):
        if localized.exists() and localized.stat().st_size == 44429312:
            break
        page.wait_for_timeout(500)
    assert digest(localized) == 'be07d032fd18d9a69a130381ab2a029315e4d9442054a6667dd7d9194dbd71a6'
    print('PASS Continued 1.1.4, original shell, settings and matching Chinese runtime', flush=True)


def run(pw, root, binary, proxy):
    core = root / 'VODKA-CONTINUED'
    (root / 'Gamefile').mkdir()
    (root / 'Gamefile/game_scarlett_master.exe').touch()
    markers = [core / 'mods/user-fixture.txt', core / 'cache/user-fixture.bin']
    for marker in markers:
        marker.parent.mkdir(exist_ok=True)
        marker.write_bytes(b'keep')
    key = sha256(str(root).upper().encode()).hexdigest().upper()
    config = root / 'profile/AppData/Roaming/me.gbtgame.vodka-launcher/installs' / key / 'continued'
    config.mkdir(parents=True)
    (config / 'launcher-config.json').write_text(
        '{"language":"zh-CN","launch":{"autoRuntimes":false}}', encoding='utf-8')
    exe = Path(shutil.copyfile(binary, root / 'test-shell.exe'))
    original = digest(exe)
    with isolated_page(pw, root, exe, track='vodka-continued', ready='#tab-Tracks') as (page, _):
        assert invoke(page, 'bootstrap', {})['appVersion'] == '1.1.3'
        process, = [p for p in psutil.process_iter(['exe']) if p.info['exe'] and Path(p.info['exe']) == exe]
        port = re.search(r'--remote-debugging-port=(\d+)', process.environ()['WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS'])[1]
        url = f'http://127.0.0.1:{port}'
        previous = debugger_url(url)
        page.locator('#tab-System').click()
        # An empty game fixture is not Play-ready, so use the version menu.
        # The banner and this button share the same review and install action.
        page.locator('#rail-update-btn').click()
        review = page.locator('#menu-update')
        for attempt in range(2):
            try:
                expect(review).to_contain_text('1.1.4', timeout=27000)
                break
            except AssertionError:
                print('Initial version lookup', page.locator('#update-result').text_content(), flush=True)
                if attempt:
                    raise
                page.locator('#menu-check').click()
        review.click(timeout=30000)
        confirm = page.locator('dialog.version-picker .btn.primary')
        expect(confirm).to_be_visible()
        if proxy.upstream:
            address = f'http://127.0.0.1:{proxy.server_address[1]}'
            invoke(page, 'gbt_network', {'operation': 'save', 'config': {'mode': 'custom', 'url': address}})
        confirm.click()
        for _ in range(800):
            if not process.is_running():
                break
            try:
                # System checks may post a transient notice during a download.
                # An actual failed update unlocks the UI and hides its progress.
                if not page.is_closed() and page.locator('#update-progress').is_hidden():
                    errors = page.locator('#notice.error:visible').all_inner_texts()
                    if errors:
                        raise AssertionError(errors[0])
            except Error:
                if not page.is_closed():
                    raise
            time.sleep(.5)
        assert not process.is_running(), 'Update failed to restart the launcher'
        if proxy.upstream:
            assert proxy.interrupted.is_set() and proxy.connections >= 3, proxy.connections
        print('Received and installed 1.1.4, waiting for the replacement window', flush=True)
        check_restart(pw, url, previous, root, exe, original)
        assert all(marker.read_bytes() == b'keep' for marker in markers)
        print('PASS mod and cache markers retained')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('launcher', type=Path, nargs='?', default=UI.parents[2] / 'bin/GTA6中文启动器.exe')
    parser.add_argument('--proxy-port', type=int)
    args = parser.parse_args()
    if digest(args.archive) != '1354c980b8685088cabe33ceeed6ee4e179333a92aef202f55e2f0b01c5bc964':
        parser.error('Expected the official Continued 1.1.3 Windows ZIP')
    with tempfile.TemporaryDirectory(prefix='gbt-live-update-', ignore_cleanup_errors=True) as temp, \
            ThreadingTCPServer(('127.0.0.1', 0), InterruptHandshake) as proxy, sync_playwright() as pw:
        root = Path(temp).resolve()
        with zipfile.ZipFile(args.archive) as archive:
            archive.extractall(root / 'VODKA-CONTINUED')
        proxy.upstream = args.proxy_port
        proxy.connections = 0
        proxy.guard = threading.Lock()
        proxy.interrupted = threading.Event()
        proxy.daemon_threads = True
        threading.Thread(target=proxy.serve_forever, daemon=True).start()
        try:
            run(pw, root, args.launcher, proxy)
        finally:
            proxy.shutdown()
            for process in psutil.process_iter(['exe']):
                if process.info['exe'] and Path(process.info['exe']) == root / 'test-shell.exe':
                    try:
                        process.terminate()
                        process.wait(timeout=6)
                    except psutil.NoSuchProcess:
                        pass


if __name__ == '__main__':
    main()
