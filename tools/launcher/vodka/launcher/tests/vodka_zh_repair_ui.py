"""Exercise real recovery in the packaged app after a manual VODKA update, without launching a game."""
from pathlib import Path
import shutil
import tempfile

from playwright.sync_api import expect, sync_playwright
from steam_desktop_ui import isolated_page
from vodka_zh_runtime import DICTIONARY, EXE, OFFICIAL, OFFICIAL_SHA, RUNTIME_SHA, digest


def main():
    assert digest(OFFICIAL) == OFFICIAL_SHA
    with tempfile.TemporaryDirectory(prefix="gbt-zh-ui-", ignore_cleanup_errors=True) as temp, sync_playwright() as pw:
        install = Path(temp).resolve()
        launcher = Path(shutil.copyfile(EXE, install / "launcher-test.exe"))
        (install / "Gamefile").mkdir()
        (install / "Gamefile/game_scarlett_master.exe").touch()
        root = install / "VODKA"
        root.mkdir()
        official = Path(shutil.copyfile(OFFICIAL, root / "vodka.exe"))
        (root / "CHANGELOG.md").write_text("## 0.9.1 - Release\n")
        (root / ".gbt-vodka-version").write_text("v0.9.0")
        localized = root / "vodka-zh.exe"
        localized.write_bytes(b"stale runtime")
        with isolated_page(pw, install, launcher) as (page, _):
            page.locator("#tab-Play").click()
            status = page.locator("#gbt-vodka-zh")
            expect(status).to_have_attribute("data-ready", "false", timeout=20000)
            page.locator('[data-action="gbt-vodka-zh-repair"]').click()
            expect(status).to_have_attribute("data-ready", "true", timeout=30000)
            assert digest(official) == OFFICIAL_SHA
            assert digest(localized) == RUNTIME_SHA
            dictionary = install / "profile/AppData/Local/GBTGame/Launcher/vodka-zh/zh-CN.tsv"
            assert dictionary.read_bytes() == DICTIONARY.read_bytes()
            print("PASS real WebView repair replaced stale Chinese runtime, kept manual official update and restored shared TSV")


if __name__ == "__main__":
    main()
