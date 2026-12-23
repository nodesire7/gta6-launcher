"""Verify the larp-more-better track and independent per-track settings pages."""
import argparse
import re
import shutil
import tempfile
import zipfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from steam_desktop_ui import isolated_page, select_track

BASE = Path(__file__).resolve().parents[1]


def frame_value(page):
    return page.locator("#row-frame_rate [role=combobox] bdi").text_content()


def choose_frame(page, value):
    trigger = page.locator("#row-frame_rate [role=combobox]")
    trigger.scroll_into_view_if_needed()
    trigger.click()
    page.locator("#dropdown-list").get_by_role("option", name=value, exact=True).click()
    expect(trigger.locator("bdi")).to_have_text(value)


def wait_settings_tab(page, key, category="graphics"):
    page.locator("#tab-Settings").click()
    page.locator(f"#category-{category}").click()
    expect(page.locator(f"#row-{key}")).to_be_visible(timeout=20_000)


def wait_vodka_display(page):
    wait_settings_tab(page, "first_person_fov", "game")
    page.locator("#category-display").click()
    expect(page.locator("#row-frame_rate [role=combobox]")).to_be_visible()


def dismiss_dialogs(page):
    page.wait_for_timeout(1500)
    for _ in range(3):
        dialogs = page.locator("dialog[open]")
        if not dialogs.count():
            return
        close = dialogs.first.locator("button").filter(has_text=re.compile(r"否，保留当前版本|关闭|取消|跳过"))
        if close.count():
            close.first.click()
        else:
            page.keyboard.press("Escape")
        page.wait_for_timeout(500)


def switch_track(page, track, expected_root):
    page.locator("#tab-Play").click()
    page.wait_for_selector("#gbt-track-trigger", timeout=20000)
    picker = page.locator("#gbt-track")
    select_track(page, track)
    page.wait_for_function(
        "root => document.querySelector('#gbt-track-root')?.textContent?.includes(root)",
        arg=expected_root,
        timeout=20000,
    )
    # A v0.8.1 update offer keeps the track picker disabled until dismissed.
    dismiss_dialogs(page)
    expect(picker).to_be_enabled(timeout=20_000)
    expect(picker).to_have_value(track)


def main(archive):
    source = Path(r"F:\Game\GTA 6")
    exe_src = BASE.parents[1] / "bin/GTA6中文启动器.exe"
    with tempfile.TemporaryDirectory(prefix="gbt-track-settings-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        root = Path(tmp).resolve()
        (root / "Gamefile").mkdir(parents=True)
        (root / "Gamefile/game_scarlett_master.exe").touch()
        upstream = root / "VODKA"
        upstream.mkdir()
        if archive:
            with zipfile.ZipFile(archive) as package:
                for name in ("vodka.exe", "CHANGELOG.md"):
                    package.extract(name, upstream)
        else:
            for name in ("vodka.exe", "CHANGELOG.md"):
                shutil.copyfile(source / "VODKA" / name, upstream / name)
        morebetter = root / "Larp-MoreBetter"
        (morebetter / "bin").mkdir(parents=True)
        shutil.copyfile(upstream / "vodka.exe", morebetter / "bin" / "larp.exe")
        (morebetter / "BUILD.txt").write_text("larp-more-better v0.6.3\n", encoding="utf-8")
        larp = root / "Larp"
        (larp / "bin").mkdir(parents=True)
        shutil.copyfile(upstream / "vodka.exe", larp / "bin" / "larp.exe")
        (larp / "BUILD.txt").write_text("LarpCity v1.3.1 for Windows NVIDIA\n", encoding="utf-8")
        exe = Path(shutil.copyfile(exe_src, root / "launcher-test.exe"))
        with isolated_page(pw, root, exe) as (page, context):
            dismiss_dialogs(page)
            wait_vodka_display(page)
            expect(page.locator("#list-frame_rate option", has_text="45")).to_have_count(0)
            changelog = (upstream / "CHANGELOG.md").read_text(encoding="utf-8-sig")
            if changelog.partition("## ")[2].startswith("0.8.1"):
                expect(page.locator("#row-frame_pacing, #row-noLetterbox, #row-aspectRatio")).to_have_count(0)
                expect(page.locator("#setting-resolution option")).to_have_count(12)  # automatic + 11 sizes
            choose_frame(page, "30")
            assert frame_value(page) == "30"

            # Switch to the new track: settings page follows the track schema.
            switch_track(page, "morebetter", "Larp-MoreBetter")
            wait_settings_tab(page, "hud_scale")
            expect(page.locator('[data-row-key="hud_scale"]')).to_be_visible()
            # The in-game menu language follows the Chinese launcher when it is still auto/default.
            page.wait_for_function("() => document.querySelector('[data-row-key=\"language\"] select')?.value === 'zh-CN'", timeout=15000)
            assert page.locator('[data-row-key="first_person_fov"]').count() == 0
            choose_frame(page, "40")
            assert frame_value(page) == "40"
            page.locator('[data-settings-tab="upscaling"]').click()
            page.wait_for_selector('[data-row-key="rr_mode"]', timeout=10000)
            expect(page.locator('[data-row-key="rr_mode"]')).to_be_visible()

            # Back to VODKA: its own value is still there.
            switch_track(page, "vodka", "VODKA")
            wait_vodka_display(page)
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
            choose_frame(page, "25")
            assert frame_value(page) == "25"

            # VODKA keeps 30, and the official Larp track keeps 25.
            switch_track(page, "vodka", "VODKA")
            wait_vodka_display(page)
            assert frame_value(page) == "30"
            switch_track(page, "nvidia", "Larp")
            wait_settings_tab(page, "weather_fix")
            assert frame_value(page) == "25"
            print("PASS morebetter/nvidia tracks, per-track settings pages and values are independent")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, help="Use a VODKA portable ZIP instead of the installed version")
    main(parser.parse_args().archive)
