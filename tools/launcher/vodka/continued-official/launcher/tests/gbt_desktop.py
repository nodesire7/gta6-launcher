"""Exercise the packaged bridge on an isolated desktop and an empty fixture.
Run with python -B tests/gbt_desktop.py <screenshots-directory> [launcher.exe].
No game, updates or proxy traffic forwards to a real game or an external proxy.
"""
from pathlib import Path
from queue import Queue
from socketserver import BaseRequestHandler, ThreadingTCPServer
import hashlib
import shutil
import sys
import tempfile
import threading
from playwright.sync_api import sync_playwright, expect, Error

UI = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(UI.parents[1] / "launcher/tests"))
from steam_desktop_ui import isolated_page, invoke
from launcher_icon import check_window
from network_proxy import listener


class Reject(BaseRequestHandler):
    def handle(self):
        self.request.settimeout(5)
        first = self.request.recv(8192).split(b"\r\n")[0]
        self.server.attempts.put(first)
        self.request.sendall(b"HTTP/1.1 503 Service unavailable\r\nContent-Length: 0\r\n\r\n")


def check_network(page, shot):
    mode = page.locator('#gbt-mode')
    url = page.locator('#gbt-url')
    def open_dialog():
        page.locator('[data-gbt=network]').click()
        expect(mode).to_be_visible()
    def save():
        page.locator('[data-network=save]').click()
        expect(mode).to_have_count(0)
    open_dialog()
    expect(mode).to_have_value("system")
    for choice in ('fastgithub', 'auto', 'system'):
        mode.select_option(choice)
        expect(url).to_be_hidden()
        if choice == 'fastgithub':
            expect(page.locator('#gbt-mode-note')).to_contain_text('FastGithub')
            shot('FastGithub')
        save()
        open_dialog()
        expect(mode).to_have_value(choice)
    mode.select_option('custom')
    url.fill('socks5://127.0.0.1:1080')
    shot('Proxy')
    url.fill('socks5://sample:password@127.0.0.1:1080')
    save()
    open_dialog()
    expect(url).to_have_value('socks5://127.0.0.1:1080')
    assert 'password@' not in page.locator('#gbt-network').inner_text()
    saved = invoke(page, 'gbt_network', {'operation': 'get'})
    assert saved['hasCredentials'] and 'password' not in str(saved)
    try:
        invoke(page, 'gbt_network', {'operation': 'resolve'})
        raise AssertionError("Credential resolution exposed")
    except Error as error:
        assert "未知代理操作" in str(error)
    with ThreadingTCPServer(('127.0.0.1', 0), Reject) as server:
        server.attempts = Queue()
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            url.fill(f'http://127.0.0.1:{server.server_address[1]}')
            page.locator('[data-network=test]').click()
            expect(page.locator('[data-network=test]')).to_be_enabled(timeout=25000)
            assert server.attempts.get(timeout=3).startswith(b'CONNECT ')
            assert invoke(page, 'gbt_network', {'operation':'get'}) == saved
            save()
            while not server.attempts.empty():
                server.attempts.get()
            try:
                invoke(page, 'gbt_check_update', {})
                raise AssertionError("Launcher update ignored a failing proxy")
            except Error as error:
                assert '线路统一代理' in str(error), str(error)
            assert server.attempts.get(timeout=3).startswith(b'CONNECT github.com:443 ')
            while not server.attempts.empty():
                server.attempts.get()
            try:
                invoke(page, 'check_update', {})
                raise AssertionError("Continued request bypassed the proxy")
            except Error:
                pass
            assert server.attempts.get(timeout=3).startswith(b'CONNECT git.gtahub.st:443 ')
        finally:
            server.shutdown()
    for scheme, auth in [('http', True), ('socks5h', True), ('socks', False), ('socks5', False)]:
        with listener(scheme, auth) as (address, hosts):
            invoke(page, 'gbt_network', {'operation': 'save', 'config': {'mode': 'custom', 'url': address}})
            try:
                invoke(page, 'check_update', {})
                raise AssertionError('Continued request bypassed selected proxy')
            except Error as error:
                assert 'pa%3A' not in str(error) and 'pa:ss@' not in str(error)
            assert hosts and (scheme == 'socks5' or all(h == 'git.gtahub.st' for h in hosts)), (scheme, hosts)
        print('Rust proxy', scheme, 'auth' if auth else 'anonymous', flush=True)
    open_dialog()
    mode.select_option('direct')
    save()
    assert invoke(page, 'gbt_network', {'operation':'get'})['mode'] == 'direct'
    print('Proxy persistence, redaction, test, C# and Rust CONNECT passed', flush=True)


def main(out, binary):
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='gbt-official-', ignore_cleanup_errors=True) as temp, sync_playwright() as pw:
        root = Path(temp).resolve()
        for name in ('Gamefile/game_scarlett_master.exe', 'VODKA/vodka.exe',
                     'VODKA-RDNA/vodka.exe', 'VODKA-RDNA/play.ps1', 'VODKA-RDNA/scripts/get-runtimes.ps1',
                     'Larp-Victory/victory-amd.exe', 'Larp-Victory/scripts/PLAY_AMD.ps1',
                     'Larp/bin/larp.exe', 'Larp-AMD/bin/larp.exe', 'Larp-MoreBetter/bin/larp.exe',
                     'VODKA-CONTINUED/vodka-continued.exe', 'VODKA-CONTINUED/vodka-continued-launcher.exe'):
            file = root / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.touch()
        (root / 'VODKA-CONTINUED/CHANGELOG.md').write_text('## 1.0.2\n', encoding='utf-8')
        (root / 'VODKA/CHANGELOG.md').write_text('## 0.9.1\n', encoding='utf-8')
        # Keep upstream's auto-installer off in this fixture. The app should
        # still honor a real user's own saved choice on a warm restart.
        key = hashlib.sha256(str(root).upper().encode()).hexdigest().upper()
        config = root / 'profile/AppData/Roaming/me.gbtgame.vodka-launcher/installs' / key / 'continued'
        config.mkdir(parents=True)
        (config / 'launcher-config.json').write_text('{"language":"zh-CN","launch":{"autoRuntimes":false}}', encoding='utf-8')
        exe = Path(shutil.copyfile(binary, root / 'test-shell.exe'))
        with isolated_page(pw, root, exe, desktop_check=check_window, track='vodka-continued',
                           ready='#tab-Tracks') as (page, _):
            errors = []
            page.on('pageerror', lambda err: errors.append(str(err)))
            page.set_default_timeout(9000)
            def shot(name):
                page.wait_for_timeout(1050)
                page.screenshot(path=str(out / f'{name}.png'))
                print(name, flush=True)
            try:
                boot = invoke(page, 'bootstrap', {})
                assert boot['tracks']['track'] == 'vodka-continued' and boot['appVersion'] == '1.0.2'
                assert boot['config']['language'] == 'zh-CN'
                assert not boot['config']['launch']['autoRuntimes'], boot['configPath']
                for tab in ('Play', 'Settings', 'Saves', 'Mods', 'System', 'Extensions', 'Tracks'):
                    page.locator('#tab-' + tab).click()
                    shot(tab)
                    if tab == 'Extensions':
                        expect(page.locator('#tab-Extensions')).to_have_text('修改器')
                        expect(page.locator('#page-Extensions .page-title')).to_have_text('修改器')
                        expect(page.locator('#pane-Extensions h1')).to_have_text('Vodka Continued')
                        groups = page.locator('#pane-Extensions .gbt-tool-group')
                        expect(groups.locator('h2')).to_have_text(['游戏修改器', '配套工具', '脚本加载器与其他扩展'])
                        expect(groups.first.locator('h3')).to_have_text([
                            'Menyoo DX12 修改器', 'WorldSmith 修改器',
                            'Kerosene 剧情修改器', 'GTA6Master-Vodka 剧情修改器'])
                        expect(groups.locator('[data-tool]')).to_have_count(12)
                        assert page.locator('.nav').evaluate('''nav => {
                            const bounds = nav.getBoundingClientRect()
                            return [...nav.querySelectorAll('[role=tab]')].every(tab => {
                                const box = tab.getBoundingClientRect()
                                return box.left >= bounds.left - 1 && box.right <= bounds.right + 1
                            })
                        }''')
                    if tab == 'System':
                        for sub in ('Runtimes', 'Benchmark', 'Logs'):
                            page.locator(f'[data-sub="{sub}"]').first.click()
                            shot(sub)
                assert page.locator('[data-track-id]').count() >= 7
                vendor = boot['tracks']['gpuVendor']
                expected = {
                    'Nvidia': [('vodka-continued', 'N 卡首选'), ('morebetter', 'N 卡次选')],
                    'Amd': [('victory', 'A 卡首选')],
                }.get(vendor, [('nvidia', '推荐')])
                badges = page.locator('[data-track-id] .gbt-recommendation')
                expect(badges).to_have_text([label for _, label in expected])
                for track_id, label in expected:
                    expect(page.locator(f'[data-track-id="{track_id}"] .gbt-recommendation')).to_have_text(label)
                expect(page.locator('[data-track-id][aria-current=true] .gbt-current')).to_have_text('当前线路')
                print('GPU recommendations', vendor, expected, flush=True)
                page.locator('#pane-Tracks [data-gbt=about]').click()
                expect(page.locator('#gbt-about img')).to_be_visible()
                shot('About')
                assert page.locator('#gbt-about img').evaluate('e => e.complete && e.naturalWidth > 100')
                page.locator('#gbt-about [data-close]').click()
                check_network(page, shot)
                for track in ('vodka', 'vodka-rdna', 'morebetter', 'victory', 'amd', 'nvidia', 'vodka-continued'):
                    page.locator('#tab-Tracks').click()
                    page.locator(f'[data-track="{track}"][data-gbt=select]').click()
                    expect(page.locator(f'[data-track-id="{track}"]')).to_have_attribute('aria-current', 'true', timeout=25000)
                    if track == 'vodka':
                        order = page.locator('[data-track-id]').evaluate_all('(rows) => rows.map(row => row.dataset.trackId)')
                        assert order[:len(expected) + 1] == [track, *[item[0] for item in expected]], order
                        shot('ManualTrack')
                    page.locator('#tab-Settings').click()
                    if track not in ('victory', 'vodka-continued'):
                        expect(page.locator('[data-gbt-setting]').first).to_be_visible(timeout=12000)
                    shot(track + '-settings')
                    assert invoke(page, 'bootstrap', {})['tracks']['track'] == track
                assert not errors, errors
            except Exception:
                shot('Failure')
                print(errors, page.locator('body').inner_text()[:390])
                raise


if __name__ == '__main__':
    main(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else UI.parents[2] / 'bin/GTA6中文启动器.exe')
