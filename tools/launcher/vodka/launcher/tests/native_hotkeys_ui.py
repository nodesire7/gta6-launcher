"""Settings -> Keybinds shows the engine's native (fixed) hotkeys for the selected track."""
import shutil
import sys
import tempfile
import time
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

BASE = Path(r"F:\Code\larp\tools\launcher\vodka\launcher")
sys.path.insert(0, str(BASE / "tests"))
from steam_desktop_ui import isolated_page, select_track  # noqa: E402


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
            page.wait_for_selector("#gbt-track-trigger", timeout=20000)
            select_track(page, "morebetter")
            page.wait_for_function(
                "() => document.querySelector('#gbt-track-root')?.textContent?.includes('Larp-MoreBetter')",
                timeout=20000,
            )
            open_keybinds(page)
            content = page.locator("#settings-content").inner_text()
            for text in ("F10", "F9", "Ctrl+F12", "快速侧栏"):
                assert text in content, text
            # Unified keybindings are inline and use the VODKA keybind row/pill style.
            page.wait_for_selector('#unified-input-section', timeout=20000)
            page.wait_for_selector('[data-kb-capture="Movement.move_forward"][data-kb-unified="1"]', timeout=20000)
            content = page.locator("#settings-content").inner_text()
            for text in ('统一键位', '启用统一键位', '移动与载具', '鼠标与战斗', '飞行器', '恢复默认', '重新生成'):
                assert text in content, text
            assert page.locator('dialog.gbt-sheet').count() == 0
            # Click a key pill and capture a new key, like the VODKA editor.
            page.locator('[data-kb-capture="Movement.move_forward"][data-kb-unified="1"]').first.click()
            page.keyboard.press("t")
            deadline = time.monotonic() + 20
            profile_path = root / "seting" / "input-profile.ini"
            while time.monotonic() < deadline:
                if "move_forward = T" in profile_path.read_text(encoding="utf-8"):
                    break
                time.sleep(0.2)
            else:
                raise AssertionError("unified key capture did not persist move_forward = T")
            page.wait_for_timeout(1500)
            # Toggling unified input off brings back the track's own VODKA-style editor;
            # toggling it back on hides that editor and restores the unified groups.
            switch = page.locator('#unified-input-enabled')
            expect(switch).to_be_checked(timeout=20000)
            switch.evaluate('(el) => el.click()')
            expect(page.locator('[data-kb-capture="Horn"]').first).to_be_visible(timeout=20000)
            page.wait_for_selector('#unified-input-enabled', timeout=20000)
            page.locator('#unified-input-enabled').evaluate('(el) => el.click()')
            expect(page.locator('#unified-input-enabled')).to_be_checked(timeout=20000)
            expect(page.locator('[data-kb-capture="Movement.move_forward"][data-kb-unified="1"]').first).to_be_visible(timeout=20000)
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
