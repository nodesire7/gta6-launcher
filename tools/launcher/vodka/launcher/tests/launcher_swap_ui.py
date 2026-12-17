"""Run a staged self-update in a private desktop. Only disposable copies are used."""
import argparse
from hashlib import sha256
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from uuid import uuid4
import psutil
import win32con
import win32process
import win32service
import win32event
from playwright.sync_api import expect, sync_playwright
from desktop_lobby_e2e import local_port, invoke
from meritline_desktop_ui import copy_runtimes


def check(new, old, source, version, screenshot, install_drive=None, other_drive=None):
    with tempfile.TemporaryDirectory(dir=install_drive, prefix="gbt-swap-", ignore_cleanup_errors=True) as tmp, \
            tempfile.TemporaryDirectory(dir=other_drive, prefix="gbt-old-cwd-", ignore_cleanup_errors=True) as work, \
            sync_playwright() as pw:
        root = Path(tmp).resolve()
        copy_runtimes(source, root)
        staged = Path(shutil.copyfile(new, root / (".gbt-launcher-" + uuid4().hex + ".exe")))
        target = Path(shutil.copyfile(old, root / old.name))
        final = root / ("GTA6中文启动器 v" + version + ".exe")
        previous = Path(work).resolve()
        copy_runtimes(source, previous)
        untouched = Path(shutil.copyfile(old, previous / old.name))
        profile = previous / "profile"
        for folder in ("AppData/Roaming/larp-launcher", "AppData/Local", "wv", "saves"):
            (profile / folder).mkdir(parents=True)
        (profile / "AppData/Roaming/larp-launcher/config.ini").write_text(
            f"track=vodka\nvodka_root={previous/'VODKA'}\nmanual_game={previous/'Gamefile'}\n"
            f"save_data_dir={profile/'saves'}\n", encoding="utf-8")
        port = local_port()
        env = {**os.environ, "USERPROFILE": str(profile), "APPDATA": str(profile / "AppData/Roaming"),
               "LOCALAPPDATA": str(profile / "AppData/Local"), "WEBVIEW2_USER_DATA_FOLDER": str(profile / "wv"),
               "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS":
                   f"--remote-debugging-address=127.0.0.1 --remote-debugging-port={port}"}
        name = "GBT-update-" + uuid4().hex
        desktop = win32service.CreateDesktop(name, 0, win32con.GENERIC_ALL, None)
        startup = win32process.STARTUPINFO()
        startup.lpDesktop = "winsta0\\" + name
        exited = subprocess.Popen([sys.executable, "-c", "pass"])
        exited.wait()
        cmd = subprocess.list2cmdline([str(staged), "--apply-launcher-update", str(target), str(exited.pid)])
        proc, thread, pid, tid = win32process.CreateProcess(str(staged), cmd, None, None, False,
            win32con.CREATE_UNICODE_ENVIRONMENT, env, str(previous), startup)
        thread.Close()
        try:
            assert win32event.WaitForSingleObject(proc, 30_000) == win32con.WAIT_OBJECT_0
            assert win32process.GetExitCodeProcess(proc) == 0
            assert not target.exists()
            assert Path(str(target)+".gbt-backup").read_bytes() == old.read_bytes()
            assert final.read_bytes() == new.read_bytes()
            assert untouched.read_bytes() == old.read_bytes() and not (previous / final.name).exists()
            print("Current directory:", previous, "Updated:", final)
            print("PASS rename, backup and SHA-256", final.name, sha256(final.read_bytes()).hexdigest(), flush=True)
            url = f"http://127.0.0.1:{port}"
            for _ in range(150):
                try:
                    with urllib.request.urlopen(url + "/json/version", timeout=.5):
                        break
                except OSError:
                    time.sleep(.2)
            browser = pw.chromium.connect_over_cdp(url)
            ctx = browser.contexts[0]
            page = ctx.pages[0] if ctx.pages else ctx.wait_for_event("page")
            dialog = page.locator("dialog[open]").filter(has_text="Meritline")
            expect(dialog).to_be_visible(timeout=30_000)
            boot = invoke(page, "bootstrap", {})
            assert boot["justUpdated"] and boot["appVersion"] == version
            assert Path(boot["configPath"]).resolve().is_relative_to(profile)
            expect(dialog).to_contain_text("跨盘更新" if version == "2.18.0" else "Ctrl + Shift + F8")
            expect(dialog).to_contain_text("已更新至 v" + version)
            if screenshot:
                page.screenshot(path=screenshot)
            dialog.get_by_role("button", name="前往模组").click()
            expect(page.locator("#meritline-install")).to_be_enabled(timeout=15_000)
            expect(page.locator("#meritline")).to_contain_text(str(root / "VODKA/mods"))
            assert not (root / "VODKA/mods/Achievements.dll").exists()
            print("PASS restarted in isolated profile, version, release notes, Mods shortcut and opt-in", flush=True)
        finally:
            proc.Close()
            for p in psutil.process_iter(["exe"]):
                if p.info["exe"] and Path(p.info["exe"]) == final:
                    try:
                        p.terminate()
                        p.wait(timeout=6)
                    except psutil.NoSuchProcess:
                        pass
            desktop.CloseDesktop()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("new", type=Path)
    parser.add_argument("old", type=Path)
    parser.add_argument("runtime_root", type=Path)
    parser.add_argument("version")
    parser.add_argument("--screenshot")
    parser.add_argument("--install-drive")
    parser.add_argument("--other-drive")
    args = parser.parse_args()
    check(args.new, args.old, args.runtime_root, args.version, args.screenshot, args.install_drive, args.other_drive)
