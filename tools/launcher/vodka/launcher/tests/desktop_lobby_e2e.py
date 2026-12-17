"""Two packaged Windows launchers, actual WebView2 controls, Tauri IPC and UDP.

Requires Python 3.11+, playwright, WebView2, an installed VODKA/Menyoo online
component accepted by the current official release, and network access to GitHub.
Run: python desktop_lobby_e2e.py --exe PATH --install-root PATH
"""

import argparse
from contextlib import ExitStack, contextmanager
import hashlib
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import time
import urllib.request
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright


def local_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def profile_env(profile, install, debug_port):
    roaming = profile / "AppData/Roaming"
    local = profile / "AppData/Local"
    for path in (roaming / "larp-launcher", local, profile / "saves"):
        path.mkdir(parents=True, exist_ok=True)
    config = roaming / "larp-launcher/config.ini"
    if not config.exists():
        config.write_text(
            f"track=vodka\nvodka_root={install / 'VODKA'}\n"
            f"manual_game={install / 'Gamefile'}\nsave_data_dir={profile / 'saves'}\n",
            encoding="utf-8",
        )
    # A verified release cache speeds up repeated admissions. The real EXE
    # rechecks the official latest tag, archive digest and installed DLL each time.
    relative = Path("GBTGame/Launcher/Menyoo/release.zip")
    existing = Path(os.environ["LOCALAPPDATA"]) / relative
    private = local / relative
    if existing.is_file() and not private.exists():
        private.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(existing, private)
    return {
        **os.environ, "USERPROFILE": str(profile), "APPDATA": str(roaming),
        "LOCALAPPDATA": str(local), "WEBVIEW2_USER_DATA_FOLDER": str(profile / "webview2"),
        "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS":
            f"--remote-debugging-address=127.0.0.1 --remote-debugging-port={debug_port}",
    }


def invoke(page, name, args):
    return page.evaluate("([name, args]) => window.__TAURI_INTERNALS__.invoke(name, args)", [name, args])


def status(page):
    return invoke(page, "lobby_action", {"action": "status", "args": {}, "track": "vodka", "game": ""})


def invite_scopes(page):
    # These addresses are parsed only. The preview runs with the lobby disabled.
    base = "gbtroom://1/" + "ab" * 32 + "/" + "cd" * 16 + "?"
    examples = [
        ("peer=198.18.0.1:27126&peer=192.168.200.170:27126&peer=192.168.200.207:27126", "local"),
        ("peer=[fd70::1]:27126", "local"),
        ("peer=[2606:4700::1111]:27126", "publicCandidate"),
    ]
    for query, expected in examples:
        preview = invoke(page, "lobby_action", {"action": "inspect-invite", "args": {"invite": base + query},
                                               "track": "vodka", "game": ""})
        assert preview["inviteScope"] == expected, preview
    assert not status(page)["enabled"]


@contextmanager
def desktop(playwright, exe, install, profile):
    debug_port = local_port()
    env = profile_env(profile, install, debug_port)
    flags = subprocess.STARTUPINFO()
    flags.dwFlags = subprocess.STARTF_USESHOWWINDOW
    flags.wShowWindow = 0
    proc = subprocess.Popen([str(exe)], cwd=install, env=env, startupinfo=flags)
    page = None
    try:
        url = f"http://127.0.0.1:{debug_port}"
        for _ in range(180):
            try:
                with urllib.request.urlopen(url + "/json/version", timeout=0.5):
                    break
            except OSError:
                if proc.poll() is not None:
                    raise RuntimeError(f"Test launcher exited with {proc.returncode}")
                time.sleep(0.2)
        else:
            raise RuntimeError("Test WebView2 debug endpoint did not start")
        browser = playwright.chromium.connect_over_cdp(url, timeout=30_000)
        context = browser.contexts[0]
        page = context.pages[0] if context.pages else context.wait_for_event("page")
        page.set_default_timeout(15_000)
        page.wait_for_function("typeof window.__TAURI_INTERNALS__?.invoke === 'function'")
        boot = invoke(page, "bootstrap", {})
        assert Path(boot["configPath"]).resolve().is_relative_to(profile.resolve()), (
            f"Launcher configuration is not isolated: {boot['configPath']}"
        )
        print(f"{profile.name} PID {proc.pid}, launcher {boot['appVersion']}, isolated config", flush=True)
        page.locator("#pane .play-stack").wait_for(state="attached", timeout=45_000)
        page.locator('[data-tab="Multiplayer"]').click()
        page.locator('[data-directory="lan"]').click()
        expect(page.locator("#coop-enabled")).to_be_enabled(timeout=40_000)
        assert status(page)["enabled"] is False
        invite_scopes(page)
        page.locator("#coop-enabled").check()
        expect(page.locator("#coop-open-host")).to_be_enabled(timeout=15_000)
        yield page
    finally:
        if page is not None and proc.poll() is None:
            try:
                page.locator('[data-action="win-close"]').click(timeout=3_000, no_wait_after=True)
            except Exception:
                pass
        try:
            proc.wait(timeout=6)
        except subprocess.TimeoutExpired:
            proc.terminate()
            proc.wait(timeout=6)


def await_room(page, title):
    current = page.locator("#coop-current-name")
    try:
        expect(current).to_be_visible(timeout=150_000)
        expect(current).to_have_text(title)
    except AssertionError as error:
        feedback = page.locator("#coop-feedback, #coop-dialog-feedback").all_text_contents()
        raise AssertionError(f"Room {title} did not open, launcher reported {feedback}") from error


def capture(page, folder, filename):
    if folder:
        page.screenshot(path=folder / filename, mask_color="#34312e", mask=[page.locator(
            "#coop-game-value:visible, #coop-share-value:visible, #coop-invite:visible"
        )])


def create(page, title, nickname, public, screenshots=None):
    page.locator("#coop-open-host").click()
    page.locator("#coop-dialog-nick").fill(nickname)
    page.locator("#coop-name").fill(title)
    page.locator("#coop-capacity").fill("2")
    page.locator("#coop-public").set_checked(public)
    if not page.locator("#coop-address").is_visible():
        page.locator("#coop-host-form details summary").click()
    page.locator("#coop-address").fill("127.0.0.1")
    capture(page, screenshots, "01-create-room.png")
    page.locator("#coop-submit").click()
    await_room(page, title)
    return page.locator("#coop-share-value").input_value()


def leave(page):
    page.locator("#coop-leave").click()
    expect(page.locator("#coop-current")).to_be_hidden()


def listed(page, title):
    return page.locator("#coop-rooms").get_by_role("heading", name=title, exact=True)


def two_desktops(exe, install, temp, screenshots):
    key = uuid4().hex[:8]
    owner, visitor = f"房主-{key}", f"来宾-{key}"
    private, public = f"私房-{key}", f"公开房-{key}"
    with sync_playwright() as pw, ExitStack() as stack:
        host = stack.enter_context(desktop(pw, exe, install, temp / "host"))
        guest_profile = temp / "guest"
        with desktop(pw, exe, install, guest_profile) as guest:
            host_port, guest_port = status(host)["port"], status(guest)["port"]
            assert host_port != guest_port
            assert host_port and guest_port
            invite = create(host, private, owner, public=False, screenshots=screenshots)
            assert f"peer=127.0.0.1:{host_port}" in invite
            guest.locator("#coop-open-join").click()
            guest.locator("#coop-dialog-nick").fill(visitor)
            guest.locator("#coop-invite").fill(invite)
            expect(guest.locator("#coop-invite-hint")).to_contain_text("同一局域网")
            guest.locator("#coop-submit").click()
            await_room(guest, private)
            expect(host.locator("#coop-members")).to_contain_text(visitor, timeout=15_000)
            expect(listed(guest, private)).to_have_count(0)
            hr, gr = status(host)["room"], status(guest)["room"]
            assert hr["id"] == gr["id"] and hr["count"] == gr["count"] == 2
            assert hr["isHost"] and not gr["isHost"]
            assert hr["version"] and hr["version"] == gr["version"]
            assert set(m["name"] for m in gr["members"]) == {owner, visitor}
            assert isinstance(gr["latencyMs"], int) and gr["latencyMs"] >= 0
            assert gr["gameAddress"] and not gr["gameReady"]
            capture(guest, screenshots, "02-joined-room.png")
            print(f"Private invitation, 2/2 members, Menyoo {hr['version']}, UDP "
                  f"{host_port}/{guest_port}, host RTT {gr['latencyMs']} ms", flush=True)
            leave(guest)
            expect(host.locator("#coop-members")).not_to_contain_text(visitor, timeout=15_000)
            assert status(host)["room"]["count"] == 1
            guest.locator("#coop-enabled").uncheck()
            expect(guest.locator("#coop-switch-state")).to_contain_text("联机已关闭")
            expect(guest.locator("#coop-open-host")).to_be_disabled()
            assert not status(guest)["enabled"]
        # Close and reopen the real guest EXE. Only the host and guest test roots
        # are retained. Existing profiles and identities are never read as peers.
        host_identity = temp / "host/AppData/Roaming/me.gbtgame.vodka-launcher/peer-lobby/identity"
        guest_identity = guest_profile / "AppData/Roaming/me.gbtgame.vodka-launcher/peer-lobby/identity"
        assert host_identity.read_bytes() != guest_identity.read_bytes()
        known = json.loads(guest_identity.with_name("peers.json").read_text(encoding="utf-8"))
        assert any(entry["addr"].endswith(f":{host_port}") for entry in known)
        leave(host)
        create(host, public, owner, public=True)
        with desktop(pw, exe, install, guest_profile) as guest:
            heading = listed(guest, public)
            expect(heading).to_be_visible(timeout=30_000)
            row = heading.locator("xpath=../../..")
            summary = row.locator("details summary")
            if summary.is_visible():
                summary.click()
            capture(guest, screenshots, "03-public-lobby.png")
            # Persisted profile nickname and cached peers are both used here.
            expect(guest.locator("#coop-nickname")).to_have_value(visitor)
            row.get_by_role("button", name="加入", exact=True).click()
            await_room(guest, public)
            expect(host.locator("#coop-members")).to_contain_text(visitor, timeout=15_000)
            assert status(host)["room"]["id"] == status(guest)["room"]["id"]
            leave(host)
            expect(guest.locator("#coop-current")).to_be_hidden(timeout=30_000)
            expect(heading).to_have_count(0, timeout=30_000)
            print("Real guest restart, saved identity/peer cache, public list, click-to-join, host close passed", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--exe", type=Path, required=True)
    parser.add_argument("--install-root", type=Path, required=True, help="Folder containing VODKA and Gamefile")
    parser.add_argument("--screenshots", type=Path, help="Save real WebView screens with invite and address fields masked")
    args = parser.parse_args()
    exe, install = args.exe.resolve(strict=True), args.install_root.resolve(strict=True)
    if not (install / "Gamefile/game_scarlett_master.exe").is_file() or not (install / "VODKA").is_dir():
        parser.error("--install-root must contain the installed game and VODKA")
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    with exe.open("rb") as source:
        print("Testing", exe.name, "SHA-256", hashlib.file_digest(source, "sha256").hexdigest(), flush=True)
    with tempfile.TemporaryDirectory(prefix="gbt-desktop-pair-", ignore_cleanup_errors=True) as directory:
        two_desktops(exe, install, Path(directory), args.screenshots)
