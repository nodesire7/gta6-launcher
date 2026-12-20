"""VODKA v0.8.1 settings: PS5 Pro profile, HDR, perf alerts, stick options, NIS and presets."""
import re
import shutil
import sys
import tempfile
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = Path(r"F:\Code\larp\tools\launcher\vodka\launcher")
sys.path.insert(0, str(BASE / "tests"))
from steam_desktop_ui import isolated_page  # noqa: E402


def dismiss_dialogs(page):
    page.wait_for_timeout(1200)
    for _ in range(3):
        dialogs = page.locator("dialog[open]")
        if not dialogs.count():
            return
        close = dialogs.first.locator("button").filter(has_text="关闭")
        if close.count():
            close.first.click()
        else:
            dialogs.first.locator("button").last.click()
        page.wait_for_timeout(400)

def wait_file(path, timeout=10.0):
    until = time.time() + timeout
    while time.time() < until:
        if path.is_file():
            return
        time.sleep(0.1)
    raise AssertionError("settings file was not written: %s" % path)


def main():
    source = Path(r"F:\Game\GTA 6")
    exe_src = Path(r"F:\Code\larp\tools\launcher\bin\GTA6中文启动器.exe")
    with tempfile.TemporaryDirectory(prefix="gbt-v081-settings-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        root = Path(tmp).resolve()
        (root / "Gamefile").mkdir(parents=True)
        (root / "Gamefile/game_scarlett_master.exe").touch()
        (root / "VODKA").mkdir()
        for name in ("vodka.exe", "CHANGELOG.md"):
            shutil.copyfile(source / "VODKA" / name, root / "VODKA" / name)
        exe = Path(shutil.copyfile(exe_src, root / "launcher-test.exe"))
        with isolated_page(pw, root, exe) as (page, context):
            dismiss_dialogs(page)

            # Play -> quick settings: PS5 Pro console profile is selectable.
            ps5 = page.locator('button[data-seg-key="console"][data-seg-value="ps5-pro"]')
            ps5.wait_for(timeout=20000)
            ps5.click()
            page.wait_for_function(
                "() => document.querySelector('button[data-seg-key=\"console\"][data-seg-value=\"ps5-pro\"]')?.getAttribute('aria-pressed') === 'true'",
                timeout=15000,
            )
            settings = root / "profile/saves/7952987A/settings.ini"
            wait_file(settings)
            text = settings.read_text(encoding="utf-8-sig", errors="replace")
            assert re.search(r"(?m)^\s*bvh_quality\s*=\s*ultra\b", text), text[:1000]
            assert re.search(r"(?m)^\s*vehicle_max_texture_quality\s*=\s*ultra\b", text), text[:1000]
            assert re.search(r"(?m)^\s*ray_reconstruction\s*=\s*on\b", text), text[:1000]

            # The new v0.8.1 settings landed in the launcher's settings tabs.
            page.locator("#tab-Settings").click()
            page.wait_for_selector('[data-settings-tab="graphics"]', timeout=20000)
            page.locator('[data-settings-tab="graphics"]').click()
            page.wait_for_selector('[data-row-key="hdr_peak_brightness"]', timeout=20000)
            assert page.locator('[data-row-key="hdr_peak_brightness"] .setting-label').inner_text() == "HDR 峰值亮度"
            assert page.locator('[data-row-key="perf_alerts"] .setting-label').inner_text() == "性能提醒"
            expect_row = page.locator('[data-row-key="perf_alerts"]')
            expect_row.wait_for(timeout=10000)
            for key in ("panel_position", "menu_scale", "overlay_opacity"):
                page.wait_for_selector(f'[data-row-key="{key}"]', timeout=10000)
            assert page.locator('[data-row-key="panel_position"] .setting-label').inner_text() == "F9 性能面板位置"
            assert page.locator('[data-row-key="overlay_opacity"] .setting-label').inner_text() == "悬浮界面不透明度"
            assert page.locator('[data-row-key="quality-preset"] .setting-label').inner_text() == "画质预设"
            page.locator('[data-settings-tab="game"]').click()
            page.wait_for_selector('[data-row-key="autoRuntimes"]', timeout=15000)
            assert page.locator('[data-row-key="autoRuntimes"] input[type="checkbox"]').is_checked()
            page.locator('[data-settings-tab="upscaling"]').click()
            page.wait_for_selector('button[data-seg-key="upscaler_sharpener"][data-seg-value="nis"]', timeout=15000)
            page.locator('[data-settings-tab="graphics"]').click()
            page.wait_for_selector('[data-row-key="left_stick_sensitivity"]', timeout=20000)
            page.wait_for_selector('[data-row-key="right_stick_curve"]', timeout=10000)

            # Quality presets apply their own setting bundle.
            page.locator('button[data-quality-preset="performance"]').click()
            page.wait_for_timeout(2000)
            text = settings.read_text(encoding="utf-8-sig", errors="replace")
            assert re.search(r"(?m)^\s*upscaler_mode\s*=\s*balanced\b", text), text[:1000]
            assert re.search(r"(?m)^\s*draw_scale\s*=\s*70%\s*$", text), text[:1000]
            # Undo restores the pre-preset values (PS5 Pro state, not balanced).
            page.locator('button[data-preset-undo]:not([disabled])').first.click()
            page.wait_for_timeout(2000)
            text = settings.read_text(encoding="utf-8-sig", errors="replace")
            assert not re.search(r"(?m)^\s*upscaler_mode\s*=\s*balanced\b", text), text[:1000]

            # Back from Pro to Series X removes the bundle it still owns.
            page.locator("#tab-Play").click()
            page.wait_for_selector('button[data-seg-key="console"][data-seg-value="series-x"]', timeout=20000)
            page.locator('button[data-seg-key="console"][data-seg-value="series-x"]').click()
            page.wait_for_timeout(2000)
            text = settings.read_text(encoding="utf-8-sig", errors="replace")
            assert not re.search(r"(?m)^\s*bvh_quality\s*=\s*ultra\b", text), text[:1000]
            print("PASS VODKA v0.8.1 PS5 Pro profile, new settings and quality presets are in the launcher")


if __name__ == "__main__":
    main()
