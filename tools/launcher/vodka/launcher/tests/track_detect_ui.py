"""A runtime copied into place while the launcher is open is recognised without restarting."""
import shutil
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = Path(r"F:\Code\larp\tools\launcher\vodka\launcher")
sys.path.insert(0, str(BASE / "tests"))
from steam_desktop_ui import isolated_page  # noqa: E402


def main():
    source = Path(r"F:\Game\GTA 6")
    exe_src = Path(r"F:\Code\larp\tools\launcher\bin\GTA6中文启动器.exe")
    tools_src = Path(r"F:\Code\larp\tools\launcher\obj\GbtTools.exe")
    with tempfile.TemporaryDirectory(prefix="gbt-track-detect-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        root = Path(tmp).resolve()
        (root / "Gamefile").mkdir(parents=True)
        (root / "Gamefile/game_scarlett_master.exe").touch()
        for name in ("vodka.exe", "CHANGELOG.md"):
            target = root / "VODKA" / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source / "VODKA" / name, target)
        exe = Path(shutil.copyfile(exe_src, root / "launcher-test.exe"))
        with isolated_page(pw, root, exe) as (page, context):
            page.locator("#tab-Play").click()
            page.wait_for_selector("#gbt-track-trigger", timeout=20000)
            option = page.locator('#gbt-track option[value="nvidia"]')
            assert "未安装" in (option.inner_text() or ""), option.inner_text()

            # "Manually" install the official Larp runtime while the launcher is running.
            larp = root / "Larp"
            (larp / "bin").mkdir(parents=True)
            shutil.copyfile(tools_src, larp / "bin" / "larp.exe")
            (larp / "BUILD.txt").write_text("LarpCity v1.3.1 for Windows NVIDIA\n", encoding="utf-8")

            # No restart, no tab click: the refresh button picks it up.
            page.locator('[data-action="gbt-refresh-tracks"]').click()
            page.wait_for_function(
                "() => document.querySelector('#gbt-track option[value=\"nvidia\"]')?.textContent?.includes('v1.3.1')",
                timeout=20000,
            )
            assert "未安装" not in (page.locator('#gbt-track option[value="nvidia"]').inner_text() or "")
            print("PASS installed runtime recognised while the launcher stays open")

            # And the focus path works too (dispatch the event a real window focus sends).
            amd = root / "Larp-AMD"
            (amd / "bin").mkdir(parents=True)
            shutil.copyfile(tools_src, amd / "bin" / "larp.exe")
            (amd / "BUILD.txt").write_text("larp.exe built 2026.12.06 tag v2026.12.06-amd-4.6.1\n", encoding="utf-8")
            page.evaluate("window.dispatchEvent(new Event('focus'))")
            page.wait_for_function(
                "() => document.querySelector('#gbt-track option[value=\"amd\"]')?.textContent?.includes('4.6.1')",
                timeout=20000,
            )
            print("PASS installed runtime recognised on window focus")


if __name__ == "__main__":
    main()
