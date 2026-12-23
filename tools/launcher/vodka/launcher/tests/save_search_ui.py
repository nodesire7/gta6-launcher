"""Verify save backup/restore commands through the packaged launcher IPC."""
import shutil
import tempfile
from pathlib import Path

from playwright.sync_api import Error, sync_playwright

from desktop_lobby_e2e import invoke
from steam_desktop_ui import isolated_page
from track_settings_ui import dismiss_dialogs

BASE = Path(__file__).resolve().parents[1]


def main():
    source = Path(r"F:\Game\GTA 6")
    exe_src = BASE.parents[1] / "bin/GTA6中文启动器.exe"
    with tempfile.TemporaryDirectory(prefix="gbt-save-ui-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        root = Path(tmp).resolve()
        (root / "Gamefile").mkdir()
        (root / "Gamefile/game_scarlett_master.exe").touch()
        (root / "VODKA").mkdir()
        for name in ("vodka.exe", "CHANGELOG.md"):
            shutil.copyfile(source / "VODKA" / name, root / "VODKA" / name)
        exe = Path(shutil.copyfile(exe_src, root / "launcher-test.exe"))
        with isolated_page(pw, root, exe) as (page, context):
            dismiss_dialogs(page)
            saves = root / "profile/saves"
            slot = saves / "7952987A/saves/profile/game/SARC0001/save"
            slot.parent.mkdir(parents=True)
            slot.write_bytes(b"first")
            unrelated = saves / "keep.txt"
            unrelated.write_bytes(b"keep")
            result = invoke(page, "backup_saves", {"dataDir": str(saves)})
            backup_dir, size = result.split("|")
            assert Path(backup_dir).is_dir() and int(size) > 0, result
            names = invoke(page, "list_save_backups", {})
            assert Path(backup_dir).name in names, names
            slot.write_bytes(b"second")
            unrelated.write_bytes(b"changed")
            for data, name in [(root, Path(backup_dir).name), (saves, "../unsafe")]:
                try:
                    invoke(page, "restore_saves", {"dataDir": str(data), "name": name})
                except Error:
                    pass
                else:
                    raise AssertionError("A stale directory or untrusted ID was accepted")
                assert slot.read_bytes() == b"second"
            invoke(page, "restore_saves", {"dataDir": str(saves), "name": Path(backup_dir).name})
            assert slot.read_bytes() == b"first"
            assert unrelated.read_bytes() == b"changed"
            names = invoke(page, "list_save_backups", {})
            undo = next(name for name in names if name.startswith("auto-before-restore-"))
            invoke(page, "restore_saves", {"dataDir": str(saves), "name": undo})
            assert slot.read_bytes() == b"second"
            print("PASS backup/restore round-trip with automatic safety backup:", backup_dir)
            # Global settings search box is rendered and filters rows.
            page.locator("#tab-Settings").click()
            page.locator('[data-settings-tab="controls"]').click()
            page.locator("#settings-global-search").fill("ray")
            row = page.locator('.setting-row[data-row-key="ray_reconstruction"]')
            row.wait_for(timeout=8000)
            page.locator("#settings-global-search").fill("神经")
            neural = page.locator('.setting-row[data-row-key="neural_rendering"]')
            neural.wait_for(timeout=8000)
            page.locator("#settings-global-search").fill("")
            page.locator('[data-settings-tab="graphics"]').click()
            neural.wait_for(timeout=8000)
            print("PASS global settings search filters across tabs")


if __name__ == "__main__":
    main()
