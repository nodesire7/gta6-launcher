"""Exercise the optional VODKA release prompt in the packaged WebView."""
import argparse
from pathlib import Path
import shutil
import tempfile

from playwright.sync_api import expect, sync_playwright

from steam_desktop_ui import isolated_page


# Use actual local track detection and UI. Substitute release metadata and record
# launch/install requests so the test never plays a title or modifies a user profile.
FIXTURE = """() => {
    const fetch = window.fetch.bind(window);
    window.updateTest = { started: [], installs: [] };
    const ok = data => Promise.resolve(new Response(JSON.stringify(data), {
        headers: { 'Tauri-Response': 'ok', 'content-type': 'application/json' }
    }));
    window.fetch = (url, options) => {
        const ipc = new URL(url, location.href);
        if (ipc.hostname === 'ipc.localhost' && options?.body) {
            if (ipc.pathname === '/start_process') {
                updateTest.started.push(JSON.parse(options.body));
                document.documentElement.dataset.testLaunch = String(updateTest.started.length);
                return ok(null);
            }
            if (ipc.pathname === '/gbt_action') {
                const input = JSON.parse(options.body);
                if (input.action === 'vodka-latest') {
                    return ok({tag: 'v0.7.0', title: 'VODKA v0.7.0', notes: 'Official release details'});
                }
                if (input.action === 'install' || (input.action === 'workspace' && JSON.parse(input.arg).op === 'install-vodka')) {
                    updateTest.installs.push(input);
                    document.documentElement.dataset.testInstall = String(updateTest.installs.length);
                    return ok('测试完成');
                }
            }
        }
        return fetch(url, options);
    };
}"""


def check(launcher: Path, previous: Path):
    with tempfile.TemporaryDirectory(prefix="gbt-vodka-offer-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        install = Path(tmp)
        exe = Path(shutil.copyfile(launcher, install / "launcher-test.exe"))
        runtime = install / "VODKA"
        runtime.mkdir()
        for file in ("vodka.exe", "CHANGELOG.md"):
            shutil.copyfile(previous / file, runtime / file)
        (runtime / ".gbt-vodka-version").write_text("v0.6.3", encoding="utf-8")
        game = install / "Gamefile"
        game.mkdir()
        (game / "game_scarlett_master.exe").touch()
        with isolated_page(pw, install, exe) as (page, context):
            context.add_init_script("(" + FIXTURE + ")()")
            page.reload()
            sheet = page.locator("dialog[open]")
            expect(sheet).to_contain_text("v0.6.3", timeout=25000)
            expect(sheet).to_contain_text("v0.7.0")
            expect(sheet).to_contain_text("第一人称视野")
            sheet.get_by_role("button", name="否，保留当前版本").click()
            page.locator("#topbar-launch").click()
            expect(page.locator("html")).to_have_attribute("data-test-launch", "1")
            assert page.evaluate("updateTest.started[0].track") == "vodka"
            assert page.evaluate("updateTest.started[0].kind") == "play"
            selected = page.evaluate("updateTest.started[0].config.paths")
            assert Path(selected["larpExe"]) == runtime / "vodka.exe"
            assert Path(selected["gameDir"]) == game
            assert not page.evaluate("updateTest.installs")
            page.get_by_role("button", name="检查 VODKA 更新").click()
            expect(sheet).to_contain_text("更新内容")
            sheet.get_by_role("button", name="是，立即更新").click()
            expect(page.locator("html")).to_have_attribute("data-test-install", "1")
            assert page.evaluate("JSON.parse(updateTest.installs[0].arg).value") == "v0.7.0"
            print("PASS optional release notes, decline and launch existing runtime, accept and request verified v0.7.0 install")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exe", type=Path)
    parser.add_argument("previous_runtime", type=Path)
    args = parser.parse_args()
    check(args.exe, args.previous_runtime)
