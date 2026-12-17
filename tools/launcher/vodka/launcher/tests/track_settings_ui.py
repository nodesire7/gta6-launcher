"""Verify the larp-more-better track and independent per-track settings pages."""
import shutil
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

BASE = Path(r"F:\Code\larp\tools\launcher\vodka\launcher")
sys.path.insert(0, str(BASE / "tests"))
from steam_desktop_ui import isolated_page  # noqa: E402


def frame_value(page):
    select = page.locator('[data-row-key="frame_rate"] select')
    if select.count():
        return select.input_value()
    return page.locator('button[data-seg-key="frame_rate"][aria-pressed="true"]').get_attribute("data-seg-value")


def wait_settings_tab(page, key):
    page.wait_for_selector("#tab-Settings", timeout=30000)
    page.locator("#tab-Settings").click()
    page.wait_for_selector('[data-settings-tab="graphics"]', timeout=20000)
    page.locator('[data-settings-tab="graphics"]').click()
    page.wait_for_selector(f'[data-row-key="{key}"]', timeout=20000)


def dismiss_dialogs(page):
    page.wait_for_timeout(1500)
    for _ in range(3):
        dialogs = page.locator("dialog[open]")
        if not dialogs.count():
            return
        close = dialogs.first.locator("button").filter(has_text="关闭")
        if close.count():
            close.first.click()
        else:
            dialogs.first.locator("button").last.click()
        page.wait_for_timeout(500)


def switch_track(page, track, expected_root):
    page.locator("#tab-Play").click()
    page.wait_for_selector("#gbt-track", timeout=20000)
    page.select_option("#gbt-track", track)
    page.wait_for_function(
        "root => document.querySelector('#gbt-track-root')?.textContent?.includes(root)",
        arg=expected_root,
        timeout=20000,
    )
    dismiss_dialogs(page)


def main():
    source = Path(r"F:\Game\GTA 6")
    exe_src = Path(r"F:\Code\larp\tools\launcher\bin\GTA6中文启动器.exe")
    with tempfile.TemporaryDirectory(prefix="gbt-track-settings-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        root = Path(tmp).resolve()
        (root / "Gamefile").mkdir(parents=True)
        (root / "Gamefile/game_scarlett_master.exe").touch()
        for name in ("vodka.exe", "CHANGELOG.md"):
            target = root / "VODKA" / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source / "VODKA" / name, target)
        morebetter = root / "Larp-MoreBetter"
        (morebetter / "bin").mkdir(parents=True)
        shutil.copyfile(source / "VODKA" / "vodka.exe", morebetter / "bin" / "larp.exe")
        (morebetter / "BUILD.txt").write_text("larp-more-better v0.6.3\n", encoding="utf-8")
        larp = root / "Larp"
        (larp / "bin").mkdir(parents=True)
        shutil.copyfile(source / "VODKA" / "vodka.exe", larp / "bin" / "larp.exe")
        (larp / "BUILD.txt").write_text("LarpCity v1.3.1 for Windows NVIDIA\n", encoding="utf-8")
        exe = Path(shutil.copyfile(exe_src, root / "launcher-test.exe"))
        with isolated_page(pw, root, exe) as (page, context):
            # VODKA page uses the VODKA schema; change its frame cap.
            wait_settings_tab(page, "first_person_fov")
            page.locator('button[data-seg-key="frame_rate"][data-seg-value="30"]').click()
            page.wait_for_timeout(1500)
            assert frame_value(page) == "30"

            # Switch to the new track: settings page follows the track schema.
            switch_track(page, "morebetter", "Larp-MoreBetter")
            wait_settings_tab(page, "hud_scale")
            expect(page.locator('[data-row-key="hud_scale"]')).to_be_visible()
            # The in-game menu language follows the Chinese launcher when it is still auto/default.
            page.wait_for_function("() => document.querySelector('[data-row-key=\"language\"] select')?.value === 'zh-CN'", timeout=15000)
            assert page.locator('[data-row-key="first_person_fov"]').count() == 0
            page.wait_for_selector('[data-row-key="frame_rate"] select', timeout=10000)
            page.locator('[data-row-key="frame_rate"] select').select_option("40")
            page.wait_for_timeout(1500)
            assert frame_value(page) == "40"
            page.locator('[data-settings-tab="upscaling"]').click()
            page.wait_for_selector('[data-row-key="rr_mode"]', timeout=10000)
            expect(page.locator('[data-row-key="rr_mode"]')).to_be_visible()

            # Back to VODKA: its own value is still there.
            switch_track(page, "vodka", "VODKA")
            wait_settings_tab(page, "first_person_fov")
            assert page.locator('[data-row-key="hud_scale"]').count() == 0
            assert frame_value(page) == "30"

            # And the new track still remembers its own value.
            switch_track(page, "morebetter", "Larp-MoreBetter")
            wait_settings_tab(page, "hud_scale")
            assert frame_value(page) == "40"

            # Official Larp (nvidia) uses the larpcity schema and its own store.
            switch_track(page, "nvidia", "Larp")
            wait_settings_tab(page, "weather_fix")
            expect(page.locator('[data-row-key="weather_fix"]')).to_be_visible()
            assert page.locator('[data-row-key="first_person_fov"]').count() == 0
            assert page.locator('[data-row-key="frame_warp"]').count() == 0
            expect(page.locator('[data-row-key="fov_third_on_foot"]')).to_be_visible()
            page.locator('[data-settings-tab="upscaling"]').click()
            page.wait_for_selector('[data-row-key="antilag2"]', timeout=10000)
            page.locator('[data-settings-tab="graphics"]').click()
            page.wait_for_selector('[data-row-key="frame_rate"] select', timeout=10000)
            page.locator('[data-row-key="frame_rate"] select').select_option("25")
            page.wait_for_timeout(1500)
            assert frame_value(page) == "25"

            # VODKA keeps 30, and the official Larp track keeps 25.
            switch_track(page, "vodka", "VODKA")
            wait_settings_tab(page, "first_person_fov")
            assert frame_value(page) == "30"
            switch_track(page, "nvidia", "Larp")
            wait_settings_tab(page, "weather_fix")
            assert frame_value(page) == "25"
            print("PASS morebetter/nvidia tracks, per-track settings pages and values are independent")


if __name__ == "__main__":
    main()
