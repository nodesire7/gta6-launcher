"""Play a marker-only Continued fixture while its translation lookup is stalled.

Windows, pywin32, Playwright and the .NET Framework compiler are required.
Run python -B tests/gbt_launch_desktop.py [packaged-launcher.exe].
"""
import hashlib
import json
import os
from pathlib import Path
import shutil
from socketserver import BaseRequestHandler, ThreadingTCPServer
import subprocess
import sys
import tempfile
import threading
from time import monotonic

from playwright.sync_api import expect, sync_playwright

UI = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(UI.parents[1] / 'launcher/tests'))
from steam_desktop_ui import isolated_page, invoke


STAND_IN = r'''
using System;
using System.IO;
using System.Threading;

class Marker {
    static int Main(string[] args) {
        // PC checks can probe "nvprofile". Only a Play invocation counts.
        if (args.Length == 0 || args[0] != "run") return 0;
        var dir = AppDomain.CurrentDomain.BaseDirectory;
        File.WriteAllLines(Path.Combine(dir, "started.tmp"), args);
        File.Move(Path.Combine(dir, "started.tmp"), Path.Combine(dir, "started.txt"));
        for (int i = 0; i < 300; i++) {
            if (File.Exists(Path.Combine(dir, "release"))) {
                File.WriteAllText(Path.Combine(dir, "returned"), "ok");
                return 0;
            }
            Thread.Sleep(50);
        }
        return 1;
    }
}
'''


def fixture(root):
    engine = root / 'VODKA-CONTINUED'
    (engine / 'shader-replace').mkdir(parents=True)
    (engine / 'cache').mkdir()
    (engine / 'vodka-continued-launcher.exe').touch()
    (engine / 'CHANGELOG.md').write_text('## 1.0.2\n', encoding='utf-8')
    (root / 'Gamefile').mkdir()
    (root / 'Gamefile/game_scarlett_master.exe').touch()
    (engine / 'fixture.cs').write_text(STAND_IN, encoding='utf-8')
    compiler = Path(os.environ['WINDIR']) / 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    subprocess.run([compiler, '/nologo', '/out:vodka-continued.exe', 'fixture.cs'], cwd=engine, check=True)
    with (engine / 'vodka-continued.exe').open('ab') as exe:
        exe.write(b'VODKA-BUILD-ID:012345abcdef-20260101000000;')
    key = hashlib.sha256(str(root).upper().encode()).hexdigest().upper()
    config = root / 'profile/AppData/Roaming/me.gbtgame.vodka-launcher/installs' / key / 'continued'
    config.mkdir(parents=True)
    (config / 'launcher-config.json').write_text(json.dumps({
        'language': 'zh-CN',
        'paths': {'cacheDir': str(engine / 'cache')},
        'launch': {'autoRuntimes': False, 'autoMinimize': False, 'renderer': 'normal'},
    }), encoding='utf-8')
    return engine


class StallLookup(BaseRequestHandler):
    """Never forward requests. Hold the translation lookup until Play has returned."""
    def handle(self):
        self.request.settimeout(5)
        first = self.request.recv(2048).split(b'\r\n', 1)[0]
        if first.startswith(b'CONNECT api.github.com:443 '):
            self.server.waiting.set()
            self.server.release.wait(15)
        self.request.sendall(b'HTTP/1.1 503 Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')


def play(page, root, engine, server):
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(8000)
    address = f'http://127.0.0.1:{server.server_address[1]}'
    invoke(page, 'gbt_network', {'operation': 'save', 'config': {'mode': 'custom', 'url': address}})
    # Only advertise the simulated new build once the loopback proxy is saved.
    (engine / 'CHANGELOG.md').write_text('## 99.0.0\n', encoding='utf-8')
    # The stand-in implements only the Legacy 'run' command. Keep that
    # selection when the upgrade asks whether to enable Native.
    page.evaluate("localStorage.setItem('vodka.nativeAsked', '1')")
    page.reload()
    page.wait_for_selector('#tab-Play', state='attached', timeout=20000)
    boot = invoke(page, 'bootstrap', {})
    assert boot['tracks']['track'] == 'vodka-continued' and boot['appVersion'] == '99.0.0'
    config = boot['config']
    assert not config['launch']['autoRuntimes'] and not config['launch']['autoMinimize']
    for key, path in [('larpExe', engine / 'vodka-continued.exe'), ('gameDir', root / 'Gamefile'),
                      ('dataDir', root / 'profile/saves'), ('cacheDir', engine / 'cache')]:
        if Path(config['paths'][key]).resolve() != path:
            raise RuntimeError(f'Unexpected fixture path for {key}, refusing to launch')
    assert invoke(page, 'gbt_network', {'operation': 'get'})['url'] == address
    page.locator('#tab-Play').click()
    launch = page.locator('#home-launch:visible, #topbar-launch:visible').first
    expect(launch).to_be_enabled(timeout=12000)
    assert server.waiting.wait(8), 'Expected a background translation lookup through the loopback proxy'
    start = monotonic()
    launch.click()
    running = page.locator('#topbar-launch.is-running')
    expect(running).to_have_count(1, timeout=6000)
    marker = engine / 'started.txt'
    while not marker.exists() and monotonic() - start < 6:
        page.wait_for_timeout(50)
    assert marker.is_file(), 'The stand-in never received Play'
    args = marker.read_text(encoding='utf-8-sig').splitlines()
    assert args[:3] == ['run', str(root / 'Gamefile/game_scarlett_master.exe'), '--execute'], args
    assert not (engine / 'vodka-continued-zh.exe').exists()
    print(f'Play reached the stand-in in {monotonic() - start:.2f}s', flush=True)

    # Stay in Play across the 2.5 s settings refresh. The translation request
    # should still be pending while both navigation and native IPC respond.
    page.wait_for_timeout(2600)
    expect(running).to_have_count(1)
    page.locator('#tab-Tracks').click(timeout=2500)
    expect(page.locator('#gbt-zh')).to_contain_text('后台', timeout=2500)
    page.evaluate("""path => Promise.race([
        window.__TAURI_INTERNALS__.invoke('check_path', {key: 'gameDir', path}),
        new Promise((_, reject) => setTimeout(() => reject(Error('Native IPC stalled')), 2500))
    ])""", str(root / 'Gamefile'))
    (engine / 'release').touch()
    expect(running).to_have_count(0, timeout=4000)
    assert (engine / 'returned').read_text() == 'ok'
    page.locator('#tab-Play').click()
    expect(launch).to_be_enabled()
    assert not errors, errors
    print('Packaged Play returned, native IPC and UI remained responsive', flush=True)


def main(binary):
    with tempfile.TemporaryDirectory(prefix='gbt-launch-', ignore_cleanup_errors=True) as temp, \
            ThreadingTCPServer(('127.0.0.1', 0), StallLookup) as server, sync_playwright() as pw:
        root = Path(temp).resolve()
        engine = fixture(root)
        exe = Path(shutil.copyfile(binary, root / 'test-shell.exe'))
        server.waiting, server.release = threading.Event(), threading.Event()
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with isolated_page(pw, root, exe, track='vodka-continued', ready='#tab-Tracks') as (page, _):
                try:
                    play(page, root, engine, server)
                finally:
                    server.release.set()
                    (engine / 'release').touch(exist_ok=True)
        finally:
            server.release.set()
            server.shutdown()


if __name__ == '__main__':
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else UI.parents[2] / 'bin/GTA6中文启动器.exe')
