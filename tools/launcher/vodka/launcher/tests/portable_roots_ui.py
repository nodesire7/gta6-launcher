"""Run an extracted E: launcher from an F: working directory with an old F: profile."""
import argparse
import json
import os
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
import time
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright

from desktop_lobby_e2e import invoke
from meritline_desktop_ui import ROUTES, copy_runtimes, route_page
from steam_desktop_ui import isolated_page


def prepare(root, source, launcher):
    root.mkdir()
    copy_runtimes(source, root)
    for folder in ROUTES.values():
        (root / folder / "cache").mkdir()
    (root / "Gamefile/bindings.ini").write_text("[keyboard]\nHorn = H\n", encoding="utf-8")
    return Path(shutil.copyfile(launcher, root / "GTA6中文启动器.exe"))


def check(launcher, source, current_drive, old_drive):
    with (TemporaryDirectory(dir=current_drive, prefix="gbt-extracted-", ignore_cleanup_errors=True) as current_tmp,
          TemporaryDirectory(dir=old_drive, prefix="gbt-previous-", ignore_cleanup_errors=True) as old_tmp,
          sync_playwright() as pw):
        current = Path(current_tmp).resolve() / "GTA 6 新副本"
        old = Path(old_tmp).resolve() / "GTA 6 旧副本"
        assert current.drive.lower() != old.drive.lower(), "Two different local drives are required"
        exe = prepare(current, source, launcher)
        prepare(old, source, launcher)
        # Both copies exist and are valid. No path should switch just because a file went missing.
        old_config = old / "profile/AppData/Roaming/me.gbtgame.vodka-launcher/launcher-config.json"
        old_config.parent.mkdir(parents=True)
        old_config.write_text(json.dumps({
            "paths": {
                "gameDir": str(old / "Gamefile"),
                "larpExe": str(old / "VODKA/vodka.exe"),
                "cacheDir": str(old / "VODKA/cache"),
                "dataDir": str(old / "profile/saves"),
            },
        }), encoding="utf-8")
        # isolated_page creates the legacy INI with vodka_root and manual_game pointing
        # into its first directory, and uses it for CWD and all profile directories.
        # Pass the second copy's executable explicitly, just like a stale shortcut.
        clean = {k: v for k, v in os.environ.items() if not k.startswith(("GBT_", "LARP_"))}
        with patch.dict(os.environ, clean, clear=True), isolated_page(pw, old, exe) as (page, _):
            boot = invoke(page, "bootstrap", {})
            assert not boot["notice"], boot["notice"]
            page.add_locator_handler(page.locator("dialog[open]"), lambda dlg: dlg.press("Escape"))
            state = invoke(page, "gbt_action", {"action": "state", "arg": "", "game": ""})
            roots = {item["id"]: Path(item["root"]) for item in state["tracks"] if item["installed"]}
            expected = {key: current / name for key, name in ROUTES.items()}
            assert state["track"] == "vodka", state
            page.locator("#tab-Settings").click()
            page.locator('[data-settings-tab="game"]').click()
            fields = {key: Path(page.locator("#path-" + key).input_value())
                      for key in ("gameDir", "larpExe", "cacheDir")}
            print(f"Current EXE: {exe}\nOld CWD: {old}\nTracks: {roots}\nGame: {state['game']}\nUI: {fields}",
                  flush=True)
            assert roots == expected, (roots, expected)
            assert Path(state["game"]) == current / "Gamefile", state["game"]
            assert fields == {"gameDir": current / "Gamefile", "larpExe": current / "VODKA/vodka.exe",
                              "cacheDir": current / "VODKA/cache"}, fields
            for route, folder in ROUTES.items():
                # Re-check the backend after switching tracks and the live mod destination.
                route_page(page, current, route)
                page.locator("#tab-Settings").click()
                page.locator('[data-settings-tab="game"]').click()
                expect(page.locator("#path-cacheDir")).to_have_value(str(current / folder / "cache"))
                expect(page.locator("#path-gameDir")).to_have_value(str(current / "Gamefile"))
            print("PASS extracted copy owns all four mod and cache directories and Gamefile", flush=True)
        # Give WebView2 subprocesses time to release cache files after the window closes.
        time.sleep(2)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exe", type=Path)
    parser.add_argument("runtime_root", type=Path, help="Parent of the four runtime directories")
    parser.add_argument("--current-drive", type=Path, default=Path("E:/"))
    parser.add_argument("--old-drive", type=Path, default=Path("F:/"))
    args = parser.parse_args()
    check(args.exe, args.runtime_root, args.current_drive, args.old_drive)
