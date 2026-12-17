"""Read Steam directories through the packaged launcher's normal WebView2 controls.

Use --friends-room for an additional host/leave test visible to Steam friends.
No existing room is joined. The read-only default never publishes a test room.
"""

import argparse
from pathlib import Path
import tempfile

from playwright.sync_api import sync_playwright

from desktop_lobby_e2e import desktop


def read_directory(page, name):
    page.get_by_role("button", name=name, exact=True).click()
    page.wait_for_function("""() => {
        const list = document.getElementById('coop-steam-list');
        const empty = document.getElementById('coop-steam-empty');
        const error = document.getElementById('coop-steam-error');
        return !error.hidden || (!list.hidden && !document.getElementById('coop-steam-refresh').disabled &&
            (list.childElementCount > 0 || !empty.hidden && !empty.textContent.includes('正在')));
    }""", timeout=70_000)
    if page.locator("#coop-steam-error").is_visible():
        raise RuntimeError("Could not load the Steam directory. Check the signed-in Steam client.")
    print(f"{name}: {page.locator('#coop-steam-list article').count()}", flush=True)


def smoke(page, friends_room):
    read_directory(page, "Steam 公开房间")
    read_directory(page, "Steam 好友")
    page.get_by_role("button", name="Steam 公开房间", exact=True).click()
    page.locator("#coop-steam-host").click()
    if page.locator("#coop-dialog-nick").is_visible() or page.locator("#coop-address").is_visible():
        raise AssertionError("The Steam room form shows local-network fields.")
    page.locator("#coop-public").uncheck()
    if not friends_room:
        page.locator("#coop-cancel").click()
        print("Opened and cancelled the friends-only room form.", flush=True)
        return
    page.locator("#coop-name").fill("联机界面测试")
    assert page.locator("#coop-capacity").input_value() == "16"
    page.locator("#coop-capacity").fill("6")
    try:
        page.locator("#coop-submit").click()
        page.locator("#coop-steam-current").wait_for(state="visible", timeout=150_000)
        count = page.locator("#coop-steam-members li").count()
        if count < 1:
            raise AssertionError("Steam room membership is empty.")
        if not page.locator("#coop-steam-game-status").is_visible():
            raise AssertionError("Steam room has no game readiness indicator.")
        if "自动托管" not in page.locator("#coop-steam-game-hint").inner_text():
            raise AssertionError("New GBT host lacks automatic start instructions.")
        print(f"Temporary friends-only room members: {count}", flush=True)
    finally:
        leave = page.locator("#coop-steam-leave")
        if leave.is_visible():
            leave.click()
            page.locator("#coop-steam-current").wait_for(state="hidden", timeout=30_000)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--exe", required=True, type=Path)
    parser.add_argument("--install-root", required=True, type=Path)
    parser.add_argument("--friends-room", action="store_true", help="Create and leave a temporary friends-only room")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="gbt-steam-ui-", ignore_cleanup_errors=True) as directory:
        with sync_playwright() as pw, desktop(pw, args.exe.resolve(strict=True),
                                              args.install_root.resolve(strict=True), Path(directory)) as page:
            smoke(page, args.friends_room)
