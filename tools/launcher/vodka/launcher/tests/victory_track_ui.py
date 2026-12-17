"""Victory Bogdy track: appears in the list, delegates settings to the upstream launcher."""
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
    tools_src = Path(r"F:\Code\larp\tools\launcher\obj\GbtTools.exe")
    with tempfile.TemporaryDirectory(prefix="gbt-victory-ui-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        root = Path(tmp).resolve()
        (root / "Gamefile").mkdir(parents=True)
        (root / "Gamefile/game_scarlett_master.exe").touch()
        for name in ("vodka.exe", "CHANGELOG.md"):
            target = root / "VODKA" / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source / "VODKA" / name, target)
        victory = root / "Larp-Victory"
        (victory / "scripts").mkdir(parents=True)
        shutil.copyfile(tools_src, victory / "victory-amd.exe")
        (victory / "scripts" / "PLAY_AMD.ps1").write_text("# test\n", encoding="utf-8")
        (victory / ".gbt-victory-version").write_text("v2.5.0", encoding="utf-8")
        (victory / ".gbt-track").write_text("victory", encoding="utf-8")
        exe = Path(shutil.copyfile(exe_src, root / "launcher-test.exe"))
        with isolated_page(pw, root, exe) as (page, context):
            page.locator("#tab-Play").click()
            page.wait_for_selector("#gbt-track", timeout=20000)
            option = page.locator('#gbt-track option[value="victory"]')
            assert option.count() == 1
            assert "v2.5.0" in (option.inner_text() or ""), option.inner_text()
            page.select_option("#gbt-track", "victory")
            page.wait_for_function(
                "() => document.querySelector('#gbt-track-root')?.textContent?.includes('Larp-Victory')",
                timeout=20000,
            )
            assert page.locator('[aria-label="Quick graphics settings"]').count() == 0
            page.locator("#tab-Settings").click()
            page.wait_for_selector('[data-settings-tab="graphics"]', timeout=20000)
            page.wait_for_function(
                "() => document.querySelector('#settings-content')?.textContent?.includes('VIctory Bogdy')",
                timeout=20000,
            )
            expect(page.locator("#settings-content")).to_contain_text("VIctory Bogdy 由本启动器直接下载并启动引擎")
            print("PASS victory track listed/recognised and its settings page explains the direct engine launch")


if __name__ == "__main__":
    main()
