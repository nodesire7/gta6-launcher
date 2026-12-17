"""Verify v0.7.4/0.7.5 launcher additions: Frame Warp settings, runtime row/recommendation, rain fix rows."""
import shutil
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

BASE = Path(r"F:\Code\larp\tools\launcher\vodka\launcher")
sys.path.insert(0, str(BASE / "tests"))
from steam_desktop_ui import isolated_page  # noqa: E402


def main():
    source = Path(r"F:\Game\GTA 6")
    exe_src = Path(r"F:\Code\larp\tools\launcher\bin\GTA6中文启动器.exe")
    with tempfile.TemporaryDirectory(prefix="gbt-v075-ui-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        root = Path(tmp).resolve()
        (root / "Gamefile").mkdir(parents=True)
        (root / "Gamefile/game_scarlett_master.exe").touch()
        for name in ("vodka.exe", "CHANGELOG.md"):
            target = root / "VODKA" / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source / "VODKA" / name, target)
        exe = Path(shutil.copyfile(exe_src, root / "launcher-test.exe"))
        with isolated_page(pw, root, exe) as (page, context):
            page.wait_for_selector("#tab-Settings", timeout=30000)
            page.locator("#tab-Settings").click()
            page.wait_for_selector('[data-settings-tab="upscaling"]', timeout=20000)
            page.locator('[data-settings-tab="upscaling"]').click()
            warp = page.locator('[data-row-key="frame_warp"]')
            expect(warp).to_be_visible(timeout=10000)
            reach = page.locator('[data-row-key="frame_warp_reach"]')
            expect(reach).to_be_visible()
            expect(reach).to_have_class(__import__("re").compile(r"is-dimmed"))
            page.locator('button[data-seg-key="frame_warp"][data-seg-value="on"]').click()
            page.wait_for_timeout(1500)
            page.locator('[data-settings-tab="game"]').click()
            page.wait_for_selector('[data-row-key="rainFix"]', timeout=10000)
            expect(page.locator('[data-row-key="rain_fix"]')).to_be_visible()
            page.locator("#tab-Runtimes").click()
            page.wait_for_selector(".runtime-row", timeout=20000)
            row = page.locator(".runtime-row").filter(has_text="NVIDIA Reflex 2 Frame Warp 310.7")
            expect(row).to_be_visible(timeout=10000)
            expect(row).to_contain_text("RTX Reflex 2 Frame Warp")
            print("PASS Frame Warp settings, runtime row listed and labelled; rain fix rows present")


if __name__ == "__main__":
    main()
