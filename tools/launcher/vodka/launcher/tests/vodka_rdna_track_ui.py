"""WebView regression: RDNA is selectable and uses its own settings/frame-rate options."""
import shutil
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = Path(r"F:\Code\larp\tools\launcher\vodka\launcher")
sys.path.insert(0, str(BASE / "tests"))
from steam_desktop_ui import isolated_page  # noqa: E402


def frame_value(page):
    return page.locator('button[data-seg-key="frame_rate"][aria-pressed="true"]').get_attribute("data-seg-value")


def main():
    source = Path(r"F:\Game\GTA 6")
    exe_src = Path(r"F:\Code\larp\tools\launcher\bin\GTA6中文启动器.exe")
    assert (source / "VODKA-RDNA" / "play.ps1").is_file(), "install VODKA RDNA first"
    with tempfile.TemporaryDirectory(prefix="gbt-rdna-ui-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        root = Path(tmp).resolve()
        (root / "Gamefile").mkdir(parents=True)
        (root / "Gamefile/game_scarlett_master.exe").touch()
        (root / "VODKA").mkdir()
        for name in ("vodka.exe", "CHANGELOG.md"):
            shutil.copyfile(source / "VODKA" / name, root / "VODKA" / name)
        shutil.copytree(source / "VODKA-RDNA", root / "VODKA-RDNA")
        exe = Path(shutil.copyfile(exe_src, root / "launcher-test.exe"))
        with isolated_page(pw, root, exe) as (page, context):
            page.locator("#tab-Play").click()
            page.wait_for_selector("#gbt-track", timeout=20000)
            page.select_option("#gbt-track", "vodka-rdna")
            page.wait_for_function(
                "() => document.querySelector('#gbt-track-root')?.textContent?.includes('VODKA-RDNA')",
                timeout=20000,
            )
            page.wait_for_timeout(1500)
            for _ in range(3):
                dialogs = page.locator("dialog[open]")
                if not dialogs.count():
                    break
                close = dialogs.first.locator("button").filter(has_text="关闭")
                if close.count():
                    close.first.click()
                else:
                    dialogs.first.locator("button").last.click()
                page.wait_for_timeout(500)
            page.locator("#tab-Settings").click()
            page.wait_for_selector('[data-settings-tab="graphics"]', timeout=20000)
            page.locator('[data-settings-tab="graphics"]').click()
            page.wait_for_selector('[data-row-key="frame_rate"]', timeout=20000)
            # RDNA's own schema offers 45 (the VODKA v0.8.1 schema does not).
            option = page.locator('button[data-seg-key="frame_rate"][data-seg-value="45"]')
            option.wait_for(timeout=15000)
            option.click()
            page.wait_for_timeout(1500)
            assert frame_value(page) == "45"
            print("PASS VODKA RDNA UI uses its own frame-rate choices")
            return


if __name__ == "__main__":
    main()
