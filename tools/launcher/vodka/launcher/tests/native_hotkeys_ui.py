"""Settings -> Keybinds shows the engine's native (fixed) hotkeys for the selected track."""
import shutil
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

BASE = Path(r"F:\Code\larp\tools\launcher\vodka\launcher")
sys.path.insert(0, str(BASE / "tests"))
from steam_desktop_ui import isolated_page  # noqa: E402


def open_keybinds(page):
    page.wait_for_selector("#tab-Settings", timeout=30000)
    page.locator("#tab-Settings").click()
    page.wait_for_selector('[data-settings-tab="keybinds"]', timeout=20000)
    page.locator('[data-settings-tab="keybinds"]').click()
    page.wait_for_function(
        "() => document.querySelector('#settings-content')?.textContent?.includes('游戏内原生快捷键')",
        timeout=20000,
    )


def main():
    source = Path(r"F:\Game\GTA 6")
    exe_src = Path(r"F:\Code\larp\tools\launcher\bin\GTA6中文启动器.exe")
    with tempfile.TemporaryDirectory(prefix="gbt-hotkeys-ui-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        root = Path(tmp).resolve()
        (root / "Gamefile").mkdir(parents=True)
        (root / "Gamefile/game_scarlett_master.exe").touch()
        for name in ("vodka.exe", "CHANGELOG.md"):
            target = root / "VODKA" / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source / "VODKA" / name, target)
        mb = root / "Larp-MoreBetter"
        (mb / "bin").mkdir(parents=True)
        shutil.copyfile(source / "VODKA" / "vodka.exe", mb / "bin" / "larp.exe")
        (mb / "BUILD.txt").write_text("larp-more-better v0.6.3\n", encoding="utf-8")
        exe = Path(shutil.copyfile(exe_src, root / "launcher-test.exe"))
        with isolated_page(pw, root, exe) as (page, context):
            open_keybinds(page)
            content = page.locator("#settings-content").inner_text()
            for text in ("F10", "F9", "游戏内原生快捷键", "强制步行模式", "鼠标光标锁定", "第一人称视角"):
                assert text in content, text
            # switch to More Better: its own native hotkeys
            page.locator("#tab-Play").click()
            page.wait_for_selector("#gbt-track", timeout=20000)
            page.select_option("#gbt-track", "morebetter")
            page.wait_for_function(
                "() => document.querySelector('#gbt-track-root')?.textContent?.includes('Larp-MoreBetter')",
                timeout=20000,
            )
            open_keybinds(page)
            content = page.locator("#settings-content").inner_text()
            for text in ("F10", "F9", "Ctrl+F12", "快速侧栏"):
                assert text in content, text
            # Unified keybindings are the default and replace the per-track editor.
            page.wait_for_selector('#unified-input-card', timeout=20000)
            content = page.locator("#settings-content").inner_text()
            for text in ('统一键位（六条线路共用）', '编辑统一键位', '恢复默认键位'):
                assert text in content, text
            expect(page.locator('[data-action="gbt-tool-unified-input"]')).to_be_enabled(timeout=20000)
            page.locator('[data-action="gbt-tool-unified-input"]').click()
            page.wait_for_selector('dialog.gbt-sheet', timeout=20000)
            expect(page.locator('dialog.gbt-sheet')).to_contain_text('前进', timeout=20000)
            sheet = page.locator('dialog.gbt-sheet').inner_text()
            for text in ('前进', '载具油门', '鼠标控制右摇杆', '飞机开火'):
                assert text in sheet, text
            # Saving the unified editor writes the semantic profile and all native files.
            field = page.locator('dialog.gbt-sheet input[aria-label="前进（步行；驾驶默认油门）"]')
            field.wait_for(state="visible", timeout=20000)
            field.fill("T")
            page.locator('dialog.gbt-sheet button', has_text='保存设置').click()
            page.wait_for_function("() => !document.querySelector('dialog.gbt-sheet')", timeout=20000)
            status = (root / "seting" / "input-profile.ini").read_text(encoding="utf-8")
            assert "move_forward = T" in status, status[:500]
            # Wait for the post-save refresh to settle before the next gbt-* action (actions
            # share a busy guard and a click during it is intentionally ignored).
            page.wait_for_timeout(2000)
            # Toggling unified input off brings back the track's own editor; toggling it on
            # regenerates native files and hides the per-track editor again.
            page.wait_for_selector('[data-action="gbt-unified-toggle"]', timeout=20000)
            page.locator('[data-action="gbt-unified-toggle"]').click()
            page.wait_for_selector('[data-kb-capture="Horn"]', timeout=20000)
            page.locator('[data-action="gbt-unified-toggle"]').click()
            page.wait_for_function(
                "() => document.querySelector('[data-action=gbt-unified-toggle]')?.textContent?.includes('已开启')",
                timeout=20000,
            )
            assert page.locator('[data-kb-capture="Horn"]').count() == 0
            # More Better's settings follow the launcher's Chinese language.
            page.locator('[data-settings-tab="graphics"]').click()
            page.wait_for_timeout(900)
            graphics = page.locator("#settings-content").inner_text()
            for text in ("HUD 位置", "无限制"):
                assert text in graphics, text
            print("PASS native hotkeys per track, unified bindings editor, and Chinese More Better settings")


if __name__ == "__main__":
    main()
