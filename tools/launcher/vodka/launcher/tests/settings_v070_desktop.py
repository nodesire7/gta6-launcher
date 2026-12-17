"""Exercise v0.7.0 settings and shader preparation using the packaged launcher on a private desktop."""
import argparse
import os
from unittest.mock import patch
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
import time

from playwright.sync_api import expect, sync_playwright

from steam_desktop_ui import isolated_page, invoke


def wait_for(read, expected):
    deadline = time.monotonic() + 8
    while time.monotonic() < deadline:
        result = read()
        if result == expected:
            return
        time.sleep(0.1)
    raise AssertionError(f"Expected {expected!r}, last read {result!r}")


def exercise(page, install):
    saves = install / "profile/saves"

    def title(key):
        return invoke(page, "load_settings", {"dataDir": str(saves)}).get(key)

    def launch_option(key):
        return invoke(page, "bootstrap", {})["config"]["launch"][key]

    def setting_tab(name):
        page.locator(f'[data-settings-tab="{name}"]').click()

    page.locator('[data-tab="Settings"]').click()
    setting_tab("game")
    explicit = str(install / "explicit-cache")
    expect(page.locator("#path-cacheDir")).to_have_value(explicit)
    setting_tab("graphics")
    resolution = page.locator("#setting-resolution")
    resolution.select_option("3440x1440")
    wait_for(lambda: launch_option("resolution"), "3440x1440")
    fov = page.locator("#setting-first_person_fov")
    expect(fov).to_be_enabled()
    for position, value in [("1", "70"), ("51", "120"), ("0", None), ("26", "95")]:
        if position == "0":
            fov.press("Home")
        elif position == "51":
            fov.press("End")
        else:
            fov.press("Home")
            for _ in range(int(position)):
                fov.press("ArrowRight")
        wait_for(lambda: title("first_person_fov"), value)
    page.locator("#setting-panel_scale").select_option("150%")
    wait_for(lambda: title("panel_scale"), "150%")
    setting_tab("keybinds")
    pad = page.locator("#option-dsInput")
    for mode in ("native", "sdl", "auto"):
        pad.select_option(mode)
        wait_for(lambda: launch_option("dsInput"), mode)
        strength = page.locator("#option-dsTriggerStrength")
        if mode == "sdl":
            expect(strength).to_be_disabled()
        else:
            expect(strength).to_be_enabled()
    page.wait_for_selector('#unified-input-section', timeout=20000)
    page.wait_for_selector('#unified-input-enabled', timeout=20000)
    expect(page.locator('#unified-input-enabled')).to_be_checked(timeout=20000)
    # Turning unified input off restores the per-track VODKA bindings editor; turning it on
    # brings the unified inline editor back and regenerates the native files.
    page.locator('#unified-input-enabled').evaluate('(el) => el.click()')
    expect(page.locator('#unified-input-enabled')).not_to_be_checked(timeout=20000)
    expect(page.locator('[data-kb-capture="Horn"]').first).to_have_text("H", timeout=20000)
    expect(page.locator('[data-kb-capture="AircraftGear"]').first).to_have_text("G", timeout=20000)
    page.locator('#unified-input-enabled').evaluate('(el) => el.click()')
    expect(page.locator('#unified-input-enabled')).to_be_checked(timeout=20000)
    expect(page.locator('#unified-input-section')).to_be_visible(timeout=20000)
    expect(page.locator('[data-kb-capture="Horn"]')).to_have_count(0)
    setting_tab("advanced")
    page.locator("#option-prepareMode").select_option("balanced")
    wait_for(lambda: launch_option("prepareMode"), "balanced")

    page.locator('[data-tab="Play"]').click()
    for route, folder in (("nvidia", "Larp"), ("amd", "Larp-AMD"), ("lowvram", "Larp-Delusion")):
        page.locator("#gbt-track").select_option(route)
        expect(page.locator("#gbt-track")).to_be_enabled()
        page.locator('[data-tab="Settings"]').click()
        setting_tab("game")
        entry = page.locator("#path-cacheDir")
        expect(entry).to_have_value(str(install / folder / "cache"))
        assert not entry.is_editable()
        assert invoke(page, "bootstrap", {})["config"]["paths"]["cacheDir"] == explicit
        page.locator('[data-tab="Play"]').click()
    page.locator("#gbt-track").select_option("vodka")
    expect(page.locator("#gbt-track")).to_be_enabled()
    page.locator('[data-tab="Settings"]').click()
    cache = install / "new-cache"
    setting_tab("game")
    entry = page.locator("#path-cacheDir")
    entry.fill(str(cache))
    entry.press("Tab")
    wait_for(lambda: invoke(page, "bootstrap", {})["config"]["paths"]["cacheDir"], str(cache))
    assert not cache.exists()
    page.locator('[data-tab="Play"]').click()
    page.locator('[data-process="shaders"]').click()
    result = page.locator("#shader-result")
    expect(result).to_be_visible(timeout=25_000)
    text = result.inner_text()
    assert "0 / 0" in text and "完成" in text, text
    actual_log = next((install / "profile").rglob("launcher.log")).read_text(encoding="utf-8")
    assert '"--prepare-mode", "balanced"' in actual_log and "prepare-shaders" in actual_log, actual_log[-1800:]
    assert cache.is_dir()
    page.locator('[data-action="dismiss-shader-result"]').click()
    expect(result).to_be_hidden()
    page.reload()
    page.wait_for_selector("#pane .play-stack", state="attached", timeout=45_000)
    page.locator('[data-tab="Settings"]').click()
    setting_tab("graphics")
    expect(page.locator("#setting-first_person_fov")).to_have_value("26")
    expect(page.locator("#setting-panel_scale")).to_have_value("150%")
    print("PASS packaged settings: 3440x1440, FOV min/max/default/persistence, F9 scale, DualSense modes, "
          "game-folder bindings, fresh explicit cache, three Larp caches, saved override, actual Balanced preparation and persistent result", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exe", type=Path)
    parser.add_argument("vodka_dir", type=Path, help="extracted official v0.7.0 portable release")
    parser.add_argument("agility_dir", type=Path, help="verified Agility 1.620.2 directory for the D3D12 host")
    args = parser.parse_args()
    with TemporaryDirectory(prefix="gbt-settings-070-", ignore_cleanup_errors=True) as td, sync_playwright() as pw:
        install = Path(td)
        exe = Path(shutil.copyfile(args.exe, install / "launcher-test.exe"))
        shutil.copytree(args.vodka_dir, install / "VODKA", ignore=shutil.ignore_patterns("vodka-launcher.exe", "cache", "data", "logs", "mods"))
        shutil.copytree(args.agility_dir, install / "VODKA/D3D12", dirs_exist_ok=True)
        game = install / "Gamefile"
        game.mkdir()
        (game / "game_scarlett_master.exe").write_bytes(b"shader-discovery fixture")
        (game / "bindings.ini").write_text("[keyboard]\nHorn = H\n", encoding="utf-8")
        for name in ("Larp", "Larp-AMD", "Larp-Delusion"):
            binary = install / name / "bin/larp.exe"
            binary.parent.mkdir(parents=True)
            binary.write_bytes(b"route discovery only")
        with patch.dict(os.environ, {"LARP_CACHE_DIR": str(install / "explicit-cache")}), isolated_page(pw, install, exe) as (page, _):
            exercise(page, install)
