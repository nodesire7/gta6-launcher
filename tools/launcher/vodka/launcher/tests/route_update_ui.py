"""Check a route update through the manual update button with a mocked IPC offer.

The fixture has a More Better route whose new build identity is in bin/BUILD.txt
(v0.7.0-experimental) while its root BUILD.txt is stale (v0.6.3). The test
verifies the visible version, changelog, skip/update choices and the no-update
notice without touching the network or the real game install.
"""
import shutil
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

BASE = Path(r"F:\Code\larp\tools\launcher\vodka\launcher")
sys.path.insert(0, str(BASE / "tests"))
from steam_desktop_ui import isolated_page, select_track  # noqa: E402

FIXTURE = """() => {
    const fetch = window.fetch.bind(window);
    window.updateTest = { offers: 0, installs: [], skips: [] };
    const ok = data => Promise.resolve(new Response(JSON.stringify(data), {
        headers: { 'Tauri-Response': 'ok', 'content-type': 'application/json' }
    }));
    const offer = () => ({
        tag: 'v0.8.0-test', stamp: 'teststamp',
        title: 'More Better test release', notes: '测试更新说明',
        installed: true, currentVersion: 'v0.7.0-experimental'
    });
    window.fetch = (url, options) => {
        const ipc = new URL(url, location.href);
        if (ipc.hostname === 'ipc.localhost' && options?.body) {
            const input = JSON.parse(options.body);
            if (ipc.pathname === '/gbt_action') {
                if (input.action === 'install') {
                    window.updateTest.installs.push(input);
                    document.documentElement.dataset.testInstall = String(window.updateTest.installs.length);
                    return ok('More Better（通用） v0.8.0-test → 36 个文件');
                }
                if (input.action === 'workspace') {
                    const q = JSON.parse(input.arg);
                    if (q.op === 'offer' && q.value === 'manual') {
                        window.updateTest.offers++;
                        document.documentElement.dataset.testOffers = String(window.updateTest.offers);
                        if (window.updateTest.offers === 1 || window.updateTest.offers === 3) return ok(offer());
                        return ok('');
                    }
                    if (q.op === 'skip') {
                        window.updateTest.skips.push(q.value);
                        document.documentElement.dataset.testSkips = String(window.updateTest.skips.length);
                        return ok('');
                    }
                }
            }
        }
        return fetch(url, options);
    };
}"""


def main():
    source = Path(r"F:\Game\GTA 6")
    exe_src = Path(r"F:\Code\larp\tools\launcher\bin\GTA6中文启动器.exe")
    with tempfile.TemporaryDirectory(prefix="gbt-route-update-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        root = Path(tmp).resolve()
        (root / "Gamefile").mkdir(parents=True)
        (root / "Gamefile/game_scarlett_master.exe").touch()
        for name in ("vodka.exe", "CHANGELOG.md"):
            target = root / "VODKA" / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source / "VODKA" / name, target)
        mb = root / "Larp-MoreBetter"
        (mb / "bin").mkdir(parents=True)
        shutil.copyfile(source / "VODKA" / "vodka.exe", mb / "bin" / "larp.exe")
        (mb / "BUILD.txt").write_text("larp-more-better v0.6.3\n", encoding="utf-8")
        (mb / "bin" / "BUILD.txt").write_text(
            "LarpMoreBetter 0.7.0-experimental for Windows x64\nversion=0.7.0-experimental\nengine_commit=e6c0b959cc6245a8529f6a7f3e51dfee25bdc610\n",
            encoding="utf-8",
        )
        (mb / "bin" / "version.json").write_text('{"version": "0.7.0-experimental"}\n', encoding="utf-8")
        exe = Path(shutil.copyfile(exe_src, root / "launcher-test.exe"))
        with isolated_page(pw, root, exe) as (page, context):
            context.add_init_script("(" + FIXTURE + ")()")
            page.reload()
            page.locator("#tab-Play").click()
            page.wait_for_selector("#gbt-track-trigger", timeout=30000)
            select_track(page, "morebetter")
            expect(page.locator('#gbt-track option[value="morebetter"]')).to_contain_text("v0.7.0-experimental", timeout=20000)
            expect(page.locator('[data-action="gbt-install"]')).to_have_text("检查更新", timeout=20000)

            # First click: a newer release is offered with its changelog. Skip it.
            page.locator('[data-action="gbt-install"]').click()
            sheet = page.locator("dialog[open]")
            expect(sheet).to_contain_text("More Better 有新版本", timeout=20000)
            expect(sheet).to_contain_text("当前版本：v0.7.0-experimental", timeout=20000)
            expect(sheet).to_contain_text("上游版本：v0.8.0-test", timeout=20000)
            expect(sheet).to_contain_text("测试更新说明", timeout=20000)
            sheet.get_by_role("button", name="跳过").click()
            expect(sheet).to_have_count(0, timeout=20000)
            page.wait_for_function("() => updateTest.skips.length === 1", timeout=20000)
            assert page.evaluate("updateTest.skips") == ["teststamp"]
            assert page.evaluate("updateTest.installs.length") == 0

            # Second click: the mocked check reports no update. No modal is shown;
            # the status bar says the route is latest and the game can start.
            expect(page.locator('[data-action="gbt-install"]')).to_be_enabled(timeout=20000)
            page.locator('[data-action="gbt-install"]').click()
            expect(page.locator("#notice")).to_contain_text("当前已是最新版本", timeout=20000)
            expect(page.locator("#notice")).to_contain_text("可以开始游戏", timeout=20000)
            assert page.locator("dialog[open]").count() == 0
            assert page.evaluate("updateTest.offers") == 2

            # Third click: choose update after reviewing the same changelog.
            expect(page.locator('[data-action="gbt-install"]')).to_be_enabled(timeout=20000)
            page.locator('[data-action="gbt-install"]').click()
            sheet = page.locator("dialog[open]")
            expect(sheet).to_contain_text("测试更新说明", timeout=20000)
            sheet.get_by_role("button", name="更新").click()
            page.wait_for_function("() => updateTest.installs.length === 1", timeout=20000)
            expect(page.locator("#notice")).to_contain_text("已更新至 v0.8.0-test", timeout=20000)
            assert page.evaluate("updateTest.installs[0].arg") == "morebetter"
            print("PASS route update checks current version, changelog, skip/update, and no-update notice")


if __name__ == "__main__":
    main()
