"""Exercise the VODKA v0.9.0 settings page against the packaged WebView and a private profile."""
import argparse
from pathlib import Path
import re
import shutil
import tempfile
import time
import zipfile

from playwright.sync_api import expect, sync_playwright

from steam_desktop_ui import isolated_page, invoke


def expect_settings(path, **expected):
    """Allow the slider debounce and serialized backend write to complete."""
    values = {}
    until = time.monotonic() + 8
    while time.monotonic() < until:
        if path.is_file():
            text = path.read_text(encoding="utf-8-sig")
            values = dict(re.findall(r"(?m)^([a-zA-Z_0-9]+)[ \t]*=[ \t]*([^;\r\n]*?)\s*$", text))
            if all(values.get(k) == v for k, v in expected.items()):
                return
        time.sleep(.05)
    raise AssertionError((expected, values))


def choose(page, key, label):
    # Scroll before opening. The upstream dropdown closes when its containing pane scrolls.
    trigger = page.locator(f"#row-{key} [role=combobox]")
    trigger.scroll_into_view_if_needed()
    page.evaluate("() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))")
    trigger.click()
    page.locator("#dropdown-list").get_by_role("option", name=label, exact=True).click()


def check(exe, archive):
    with tempfile.TemporaryDirectory(prefix="gbt-v090-settings-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        root = Path(tmp).resolve()
        launcher = Path(shutil.copyfile(exe, root / "launcher-test.exe"))
        (root / "Gamefile").mkdir()
        (root / "Gamefile/game_scarlett_master.exe").touch()
        with zipfile.ZipFile(archive) as upstream:
            for name in ("vodka.exe", "CHANGELOG.md"):
                upstream.extract(name, root / "VODKA")
        settings = root / "profile/saves/7952987A/settings.ini"
        with isolated_page(pw, root, launcher) as (page, context):
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.set_default_timeout(10_000)
            page.locator("#tab-Settings").click()
            expect(page.locator(".tab-track [role=tab]")).to_have_text(
                ["图形", "显示", "操作设置", "游戏", "启动器", "高级"])
            expect(page.locator("#graphics-top [data-quality-preset]")).to_have_text(["最高 FPS", "性能", "平衡", "质量"])
            expect(page.locator("#row-texture_sharpness .setting-label")).to_have_text("纹理锐度")
            expect(page.locator("#row-anisotropic_filtering .setting-label")).to_contain_text("各向异性过滤")
            expect(page.locator("#row-full_reflections .setting-label")).to_have_text("全细节反射")
            expect(page.locator("#row-color_filter .setting-label")).to_have_text("减轻画面偏黄")

            # A profile can be reverted after applying the automatic 2x frame-generation preset.
            page.locator("#graphics-performance").click()
            expect_settings(settings, upscaler_mode="balanced", draw_scale="70%", frame_generation="2x",
                            crowd_density="50%", traffic_density="50%")
            expect(page.locator("#setting-draw_scale")).to_have_attribute("aria-valuetext", "70%")
            page.locator("#graphics-top [data-preset-undo]").click()
            expect_settings(settings, upscaler_mode=None, draw_scale=None, frame_generation=None)
            page.locator('#row-console [data-seg-value="ps5-pro"]').click()
            expect_settings(settings, bvh_quality="ultra", vehicle_max_texture_quality="ultra")
            page.locator('#row-console [data-seg-value="series-x"]').click()
            expect_settings(settings, bvh_quality=None, vehicle_max_texture_quality=None)
            choose(page, "texture_sharpness", "柔和")
            page.locator('#row-anisotropic_filtering [data-step="1"]').click()
            page.locator("#setting-full_reflections").check()
            slider = page.locator("#setting-color_filter")
            slider.press("ArrowRight")
            expect(slider).to_have_attribute("aria-valuetext", "25%")
            expect_settings(settings, texture_sharpness="soft", anisotropic_filtering="off",
                            full_reflections="on", color_filter="25%")
            page.locator("#row-color_filter").hover()
            page.locator("#row-reset").click()
            expect_settings(settings, color_filter=None)
            for suffix in ("passes", "style", "strength", "detail", "local_tone", "skin_detail", "auto_mask", "preset"):
                child = page.locator(f"#row-neural_rendering_{suffix}")
                expect(child.locator(".setting-label")).to_contain_text("神经渲染")
                expect(child.locator("[role=combobox]")).to_be_disabled()
            if page.locator("#setting-neural_rendering").is_enabled():
                page.locator("#setting-neural_rendering").check()
                choose(page, "neural_rendering_style", "电影")
                expect_settings(settings, neural_rendering="on", neural_rendering_style="cinematic")

            page.locator("#category-display").click()
            expect(page.locator("#row-frame_pacing .setting-label")).to_have_text("平滑帧间隔")
            pacing = page.locator("#list-frame_pacing")
            expect(pacing).to_be_checked()
            pacing.click()
            expect_settings(settings, frame_pacing="off")
            page.locator("#option-noLetterbox").click()
            choose(page, "aspectRatio", "21:9")
            resolutions = page.locator("#setting-resolution option").evaluate_all("(items) => items.map(o => o.value)")
            assert set(resolutions) == {"default", "5120x2160", "3840x1600", "3440x1440", "2560x1080"}, resolutions
            choose(page, "resolution", "3840×1600")
            expect(page.locator("#setting-resolution")).to_have_value("3840x1600")
            expect(page.locator("#option-ultrawide")).to_be_disabled()
            expect(page.locator("#row-panel_key .setting-label")).to_have_text("性能面板快捷键")
            expect(page.locator("#setting-panel_key option")).to_have_count(21)
            expect(page.locator('#setting-panel_key option[value="f10"]')).to_have_count(0)
            choose(page, "panel_key", "F8")
            expect_settings(settings, panel_key="f8", frame_pacing="off")
            config = invoke(page, "bootstrap", {})["config"]["launch"]
            assert config["noLetterbox"] and config["resolution"] == "3840x1600", config

            expect(page.locator("#row-panel_position .setting-label")).to_contain_text("F8")
            expect(page.locator("#setting-hdr_peak_brightness")).to_have_count(0)
            page.locator("#setting-hdr").check()
            peak = page.locator("#setting-hdr_peak_brightness")
            peak.press("ArrowRight")
            expect(peak).to_have_attribute("aria-valuetext", "400 尼特")
            expect_settings(settings, hdr="on", hdr_peak_brightness="400")
            page.locator("#category-controls").click()
            expect(page.locator("#setting-left_stick_sensitivity")).to_have_attribute("type", "range")
            page.locator("[data-unified-enabled]").uncheck()
            page.locator("[data-kb-bool=aircraftBumperYaw]").check()
            page.locator("[data-kb-bool=aircraftTenkeyless]").check()
            for key in ("AircraftRollLeft", "AircraftRollRight", "AircraftFire"):
                expect(page.locator(f"[data-kb-capture={key}]").first).to_be_visible()
            page.locator("[data-kb-capture=AircraftFire]").first.click()
            page.keyboard.press("P")
            expect_settings(root / "Gamefile/bindings.ini", AircraftBumperYaw="1", AircraftTenkeyless="1", AircraftFire="P")
            page.locator("#settings-global-search").fill("纹理锐度")
            expect(page.locator("#row-texture_sharpness")).to_be_visible()
            expect(page.locator("#row-frame_pacing")).to_have_count(0)
            page.locator("#search-clear").click()
            page.locator("#changed-filter").click()
            expect(page.locator("#row-frame_pacing")).to_be_visible()
            expect(page.locator("#row-texture_sharpness")).to_be_visible()
            expect(page.locator("#row-color_filter")).to_have_count(0)
            page.locator("#category-advanced").click()
            expect(page.locator("#option-streamBudget")).to_have_attribute("min", "512")
            expect(page.locator("#option-cardBudget")).to_have_attribute("min", "512")
            expect(page.locator("#option-keptMipsMb")).to_have_attribute("min", "1")
            page.locator("#category-launcher").click()
            expect(page.locator("#settings-content .theme-chip")).to_have_count(6)
            expect(page.locator("#launcher-language-trigger")).to_be_visible()
            cdp = context.new_cdp_session(page)
            cdp.send("Emulation.setDeviceMetricsOverride", {
                "width": 820, "height": 560, "mobile": False, "deviceScaleFactor": 1,
            })
            for category in ("launcher", "graphics", "display", "advanced"):
                page.locator("#category-" + category).click()
                assert page.locator("#settings-scroll").evaluate("e => e.scrollWidth <= e.clientWidth + 1"), category
            assert not errors, errors
            print("PASS VODKA v0.9.0 graphics, profiles, display, dropdowns, search, resets and persistent writes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exe", type=Path)
    parser.add_argument("archive", type=Path, help="VODKA v0.9.0 portable ZIP")
    args = parser.parse_args()
    check(args.exe, args.archive)
