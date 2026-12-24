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
    window.updateTest = { started: [], installs: [], requests: [], repairs: 0, pending: false, ready: false };
    const ok = (data, error = false) => Promise.resolve(new Response(JSON.stringify(data), {
        headers: { 'Tauri-Response': error ? 'error' : 'ok', 'content-type': 'application/json' }
    }));
    const pending = () => ok('[VODKA_ZH_PENDING] 中文包准备中。', true);
    window.fetch = (url, options) => {
        const ipc = new URL(url, location.href);
        if (ipc.hostname === 'ipc.localhost' && options?.body) {
            if (ipc.pathname === '/runtime_status') return ok([]);
            if (ipc.pathname === '/check_update') return ok({updateAvailable: false, latestVersion: ''});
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
                if (input.action === 'vodka-zh-status') {
                    const ready = updateTest.ready;
                    return ok({ready, message: ready ? '中文已就绪' : '需要恢复'});
                }
                if (input.action === 'install') return ok('未使用中文安装流程', true);
                if (input.action === 'workspace') {
                    const q = JSON.parse(input.arg);
                    if (q.op === 'vodka-zh-repair') {
                        updateTest.repairs++;
                        if (updateTest.pending) return pending();
                        updateTest.ready = true;
                        return ok('中文恢复成功');
                    }
                    if (q.op === 'vodka-history') return ok([{tag: 'v0.6.2', title: 'Earlier'}]);
                    if (['install-vodka', 'install-vodka-original', 'vodka-rollback', 'vodka-rollback-original'].includes(q.op)) {
                        updateTest.requests.push(q);
                        if (updateTest.pending && !q.op.endsWith('-original')) return pending();
                        updateTest.installs.push(q);
                        document.documentElement.dataset.testInstall = String(updateTest.installs.length);
                        return ok('测试完成');
                    }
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
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            context.add_init_script("(" + FIXTURE + ")()")
            page.reload()
            sheet = page.locator("dialog[open]")
            expect(sheet).to_contain_text("v0.6.3", timeout=25000)
            expect(sheet).to_contain_text("v0.7.0")
            expect(sheet).to_contain_text("第一人称视野")
            sheet.get_by_role("button", name="否，保留当前版本").click()
            assert page.evaluate("localStorage.getItem('gbt-vodka-declined-update')")
            page.locator("#tab-Play").click()
            status = page.locator("#gbt-vodka-zh")
            expect(status).to_contain_text("需要恢复")
            page.get_by_role("button", name="恢复游戏内中文").click()
            expect(status).to_contain_text("中文已就绪")
            expect(status).to_have_attribute("data-ready", "true")
            page.locator("#topbar-launch").click()
            expect(page.locator("html")).to_have_attribute("data-test-launch", "1", timeout=20000)
            assert page.evaluate("updateTest.repairs") == 2
            assert page.evaluate("updateTest.started[0].track") == "vodka"
            assert page.evaluate("updateTest.started[0].kind") == "play"
            selected = page.evaluate("updateTest.started[0].config.paths")
            assert Path(selected["larpExe"]) == runtime / "vodka.exe"
            assert Path(selected["gameDir"]) == game
            assert not page.evaluate("updateTest.installs")
            page.get_by_role("button", name="检查 VODKA 更新").click()
            expect(sheet).to_contain_text("更新内容")
            sheet.get_by_role("button", name="更新").click()
            expect(page.locator("html")).to_have_attribute("data-test-install", "1")
            assert page.evaluate("updateTest.installs[0]") == dict(op="install-vodka", track="vodka", value="v0.7.0")

            # Cancel, Esc and an explicit English install must be distinguishable.
            page.evaluate("updateTest.pending = true")
            for choice in ("保留当前版本", None, "仍安装英文原版"):
                page.get_by_role("button", name="检查 VODKA 更新").click()
                sheet.get_by_role("button", name="更新", exact=True).click()
                expect(sheet).to_contain_text("中文包准备中")
                assert "VODKA_ZH_PENDING" not in sheet.inner_text()
                if choice:
                    sheet.get_by_role("button", name=choice, exact=True).click()
                else:
                    page.keyboard.press("Escape")
                expect(page.locator('[data-action="gbt-install"]')).to_be_enabled(timeout=15000)
                assert page.evaluate("updateTest.installs.length") == (2 if choice == "仍安装英文原版" else 1)
            assert page.evaluate("updateTest.installs[1]") == dict(op="install-vodka-original", track="vodka", value="v0.7.0")

            page.locator("#topbar-launch").click()
            sheet.get_by_role("button", name="取消启动").click()
            expect(page.locator("#topbar-launch")).to_be_enabled()
            assert page.evaluate("updateTest.started.length") == 1
            page.locator("#topbar-launch").click()
            sheet.get_by_role("button", name="本次用英文启动").click()
            expect(page.locator("html")).to_have_attribute("data-test-launch", "2", timeout=20000)
            assert page.evaluate("updateTest.repairs") == 4

            page.locator("#tab-Settings").click()
            page.locator('[data-settings-tab="launcher"]').click()
            page.locator('[data-action="gbt-previous-versions"]').click()
            sheet.get_by_role("button", name="安装所选版本").click()
            expect(sheet).to_contain_text("v0.6.2")
            sheet.get_by_role("button", name="仍安装英文原版").click()
            expect(page.locator("html")).to_have_attribute("data-test-install", "3")
            assert page.evaluate("updateTest.requests.slice(-2)") == [
                dict(op=op, track="vodka", value="v0.6.2") for op in ("vodka-rollback", "vodka-rollback-original")
            ]
            assert not errors, errors
            print("PASS VODKA update, Chinese repair and launch, missing-pack consent and rollback")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exe", type=Path)
    parser.add_argument("previous_runtime", type=Path)
    args = parser.parse_args()
    check(args.exe, args.previous_runtime)
