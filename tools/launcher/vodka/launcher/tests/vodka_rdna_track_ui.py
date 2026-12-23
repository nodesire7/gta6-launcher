"""WebView regression: RDNA is selectable and uses its own settings/frame-rate options."""
import shutil
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from steam_desktop_ui import isolated_page
from track_settings_ui import BASE, choose_frame, dismiss_dialogs, frame_value, switch_track, wait_settings_tab


def main():
    source = Path(r"F:\Game\GTA 6")
    exe_src = BASE.parents[1] / "bin/GTA6中文启动器.exe"
    assert (source / "VODKA-RDNA" / "play.ps1").is_file(), "install VODKA RDNA first"
    with tempfile.TemporaryDirectory(prefix="gbt-rdna-ui-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        root = Path(tmp).resolve()
        (root / "Gamefile").mkdir(parents=True)
        (root / "Gamefile/game_scarlett_master.exe").touch()
        (root / "VODKA").mkdir()
        for name in ("vodka.exe", "CHANGELOG.md"):
            shutil.copyfile(source / "VODKA" / name, root / "VODKA" / name)
        rdna = root / "VODKA-RDNA"
        (rdna / "scripts").mkdir(parents=True)
        for name in ("vodka.exe", "CHANGELOG.md", "play.ps1", "scripts/get-runtimes.ps1"):
            shutil.copyfile(source / "VODKA-RDNA" / name, rdna / name)
        exe = Path(shutil.copyfile(exe_src, root / "launcher-test.exe"))
        with isolated_page(pw, root, exe) as (page, context):
            dismiss_dialogs(page)
            switch_track(page, "vodka-rdna", "VODKA-RDNA")
            wait_settings_tab(page, "frame_rate")
            expect(page.locator("#row-frame_pacing, #row-texture_sharpness, #row-noLetterbox")).to_have_count(0)
            choose_frame(page, "45")
            assert frame_value(page) == "45"
            switch_track(page, "vodka", "VODKA")
            wait_settings_tab(page, "frame_rate", "display")
            assert frame_value(page) != "45"
            switch_track(page, "vodka-rdna", "VODKA-RDNA")
            wait_settings_tab(page, "frame_rate")
            assert frame_value(page) == "45"
            print("PASS VODKA RDNA UI uses its own frame-rate choices")
            return


if __name__ == "__main__":
    main()
