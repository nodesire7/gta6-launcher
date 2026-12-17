"""Verify the auto-check toggles (launcher + upstream) default on and persist off."""
import json
import shutil
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

BASE = Path(r"F:\Code\larp\tools\launcher\vodka\launcher")
sys.path.insert(0, str(BASE / "tests"))
from steam_desktop_ui import isolated_page  # noqa: E402


def open_game_settings(page):
    page.wait_for_selector("#tab-Settings", timeout=30000)
    page.locator("#tab-Settings").click()
    page.wait_for_selector('[data-settings-tab="game"]', timeout=20000)
    page.locator('[data-settings-tab="game"]').click()
    page.wait_for_selector("#auto-check-updates", state="attached", timeout=20000)


def main():
    source = Path(r"F:\Game\GTA 6")
    exe_src = Path(r"F:\Code\larp\tools\launcher\bin\GTA6中文启动器.exe")
    with tempfile.TemporaryDirectory(prefix="gbt-autocheck-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        root = Path(tmp).resolve()
        (root / "Gamefile").mkdir(parents=True)
        (root / "Gamefile/game_scarlett_master.exe").touch()
        for name in ("vodka.exe", "CHANGELOG.md"):
            target = root / "VODKA" / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source / "VODKA" / name, target)
        exe = Path(shutil.copyfile(exe_src, root / "launcher-test.exe"))
        with isolated_page(pw, root, exe) as (page, context):
            open_game_settings(page)
            launcher = page.locator("#auto-check-updates")
            upstream = page.locator("#auto-check-upstream")
            expect(upstream).to_be_visible(timeout=8000)
            assert launcher.input_value() == "on", launcher.input_value()
            assert upstream.input_value() == "on", upstream.input_value()
            launcher.select_option("off")
            upstream.select_option("off")
            page.wait_for_timeout(1800)
            candidates = list((root / "profile").rglob("launcher-config.json"))
            assert candidates, "config not found"
            data = json.loads(candidates[0].read_text(encoding="utf-8"))
            assert data.get("autoCheckUpdates") is False, data
            assert data.get("autoCheckUpstream") is False, data
            page.reload()
            page.wait_for_selector("#pane .play-stack", state="attached", timeout=30000)
            open_game_settings(page)
            expect(page.locator("#auto-check-updates")).to_have_value("off", timeout=10000)
            expect(page.locator("#auto-check-upstream")).to_have_value("off", timeout=10000)
            print("PASS autoCheckUpdates and autoCheckUpstream persisted as false after reload")


if __name__ == "__main__":
    main()
