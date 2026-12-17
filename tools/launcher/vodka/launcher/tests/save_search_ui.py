"""Verify save backup/restore commands through the packaged launcher IPC."""
import shutil
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = Path(r"F:\Code\larp\tools\launcher\vodka\launcher")
sys.path.insert(0, str(BASE / "tests"))
from desktop_lobby_e2e import invoke  # noqa: E402
from meritline_desktop_ui import copy_runtimes  # noqa: E402
from steam_desktop_ui import isolated_page  # noqa: E402


def main():
    source = Path(r"F:\Game\GTA 6")
    exe_src = Path(r"F:\Code\larp\tools\launcher\bin\GTA6中文启动器.exe")
    with tempfile.TemporaryDirectory(prefix="gbt-save-ui-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        root = Path(tmp).resolve()
        copy_runtimes(source, root)
        saves = root / "saves-test"
        (saves / "sub").mkdir(parents=True)
        (saves / "a.txt").write_text("v1", encoding="utf-8")
        (saves / "sub" / "b.txt").write_text("keep", encoding="utf-8")
        exe = Path(shutil.copyfile(exe_src, root / "launcher-test.exe"))
        with isolated_page(pw, root, exe) as (page, context):
            result = invoke(page, "backup_saves", {"dataDir": str(saves)})
            backup_dir, size = result.split("|")
            assert Path(backup_dir).is_dir() and int(size) > 0, result
            names = invoke(page, "list_save_backups", {})
            assert Path(backup_dir).name in names, names
            (saves / "a.txt").write_text("v2", encoding="utf-8")
            (saves / "sub" / "b.txt").unlink()
            invoke(page, "restore_saves", {"dataDir": str(saves), "name": Path(backup_dir).name})
            assert (saves / "a.txt").read_text(encoding="utf-8") == "v1"
            assert (saves / "sub" / "b.txt").read_text(encoding="utf-8") == "keep"
            names = invoke(page, "list_save_backups", {})
            assert any(n.startswith("auto-before-restore") for n in names), names
            print("PASS backup/restore round-trip with automatic safety backup:", backup_dir)
            # Global settings search box is rendered and filters rows.
            page.locator("#tab-Settings").click()
            page.locator("#settings-global-search").fill("ray")
            row = page.locator('[data-row-key="ray_reconstruction"]')
            row.wait_for(timeout=8000)
            page.locator("#settings-global-search").fill("神经")
            page.locator('[data-row-key="neural_rendering"]').wait_for(timeout=8000)
            page.locator("#settings-global-search").fill("")
            page.locator('[data-settings-tab="upscaling"]').click()
            page.locator('[data-row-key="neural_rendering"]').wait_for(timeout=8000)
            print("PASS global settings search filters across tabs")


if __name__ == "__main__":
    main()
