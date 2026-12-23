"""Exercise the packaged Meritline UI against four disposable runtime copies."""
import argparse
from hashlib import sha256
from pathlib import Path
import shutil
import tempfile

from playwright.sync_api import expect, sync_playwright

from desktop_lobby_e2e import invoke
from steam_desktop_ui import isolated_page, select_track


ROUTES = {"vodka": "VODKA", "nvidia": "Larp", "amd": "Larp-AMD", "lowvram": "Larp-Delusion"}
DIGEST = "7fa89602a9791eb199d73d695c37e94c2b52741172a310eaa9491a5d0a9c8241"
PLACEHOLDER = b"an unrelated mod"


def copy_runtimes(source, install):
    (install / "Gamefile").mkdir()
    (install / "Gamefile/game_scarlett_master.exe").touch()
    for route, folder in ROUTES.items():
        files = ("vodka.exe", "CHANGELOG.md") if route == "vodka" else ("bin/larp.exe", "BUILD.txt")
        for filename in files:
            target = install / folder / filename
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source / folder / filename, target)
        # Start VODKA with no mods directory and other tracks with an existing mod.
        if route != "vodka":
            mods = install / folder / "mods"
            mods.mkdir()
            (mods / "Example.asi").write_bytes(PLACEHOLDER)


def route_page(page, install, route):
    page.locator("#tab-Play").click()
    tracks = page.locator("#gbt-track")
    expect(tracks).to_be_enabled(timeout=30_000)
    if tracks.input_value() != route:
        select_track(page, route)
        expect(tracks).to_be_enabled(timeout=30_000)
    expect(tracks).to_have_value(route)
    # The helper can discover installations outside the test folder. Never operate
    # on a discovered route unless both IPC and the actual UI select our copy.
    state = invoke(page, "gbt_action", {"action": "state", "arg": "", "game": ""})
    roots = {item["id"]: Path(item["root"]).resolve() for item in state["tracks"] if item["installed"]}
    if state["track"] != route or roots != {key: install / name for key, name in ROUTES.items()}:
        raise RuntimeError(f"Unexpected track selection or non-isolated installation: {state}")
    page.locator("#tab-Mods").click()
    card = page.locator("#meritline")
    expect(card).to_be_visible()
    folder = roots[route] / "mods"
    expect(card).to_contain_text(str(folder), timeout=15_000)
    return card, folder


def check_layout(page, context, screenshots, stage):
    cdp = context.new_cdp_session(page)
    try:
        for width, height in ((1040, 700), (820, 560)):
            cdp.send("Emulation.setDeviceMetricsOverride", {
                "width": width, "height": height, "deviceScaleFactor": 1, "mobile": False})
            problems = page.locator("#meritline").evaluate("""card => {
                const box = card.getBoundingClientRect()
                const buttons = [...card.querySelectorAll('button')].filter(el => el.offsetWidth)
                return [document.documentElement, card, ...buttons].filter(el => {
                    const r = el.getBoundingClientRect()
                    return el.scrollWidth > el.clientWidth + 1 || r.left < -1 || r.right > innerWidth + 1 ||
                        (el.tagName === 'BUTTON' && (r.left < box.left || r.right > box.right ||
                         r.top < box.top || r.bottom > box.bottom || el.scrollHeight > el.clientHeight + 1))
                }).map(el => [el.id || el.tagName, el.textContent, el.getBoundingClientRect().toJSON(),
                    el.scrollWidth,el.clientWidth,el.scrollHeight,el.clientHeight])
            }""")
            if screenshots:
                screenshots.mkdir(parents=True, exist_ok=True)
                page.screenshot(path=screenshots / f"meritline-{stage}-{width}.png")
            assert not problems, (stage, width, problems)
    finally:
        cdp.send("Emulation.clearDeviceMetricsOverride")
        cdp.detach()


def check(launcher, source, screenshots):
    with tempfile.TemporaryDirectory(prefix="gbt-meritline-ui-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        install = Path(tmp).resolve()
        exe = Path(shutil.copyfile(launcher, install / "launcher-test.exe"))
        copy_runtimes(source, install)
        with isolated_page(pw, install, exe) as (page, context):
            for route in ROUTES:
                card, folder = route_page(page, install, route)
                active = folder / "Achievements.dll"
                parked = folder / "Achievements.dll.disabled"

                def button(action, timeout=15_000):
                    control = card.locator(f"#meritline-{action}")
                    expect(control).to_be_enabled(timeout=timeout)
                    expect(card).to_contain_text(str(folder))
                    return control

                button("install")
                if route == "vodka":
                    check_layout(page, context, screenshots, "initial")
                button("install").click()
                page.wait_for_function("""() => document.querySelector('#meritline-disable') ||
                    document.querySelector('#meritline[data-busy=false] #meritline-install')""", timeout=180_000)
                if not card.locator("#meritline-disable").count():
                    raise AssertionError(page.locator('body').inner_text())
                button("disable")
                assert sha256(active.read_bytes()).hexdigest() == DIGEST and not parked.exists()
                if route == "vodka":
                    check_layout(page, context, screenshots, "enabled")
                button("disable").click()
                button("enable")
                assert sha256(parked.read_bytes()).hexdigest() == DIGEST and not active.exists()
                # Re-entering the page must show the state on disk.
                card, folder = route_page(page, install, route)
                button("enable").click()
                button("disable")
                assert sha256(active.read_bytes()).hexdigest() == DIGEST and not parked.exists()
                button("remove").click()
                button("install")
                assert not active.exists() and not parked.exists()
                if route != "vodka":
                    assert (folder / "Example.asi").read_bytes() == PLACEHOLDER
                # Leave this conflict in place when switching to the next track.
                folder.mkdir(exist_ok=True)
                active.write_bytes(PLACEHOLDER)
                card, folder = route_page(page, install, route)
                expect(card).to_contain_text("Achievements.dll")
                expect(card.locator("button:enabled:is(#meritline-install, #meritline-enable, "
                                    "#meritline-disable, #meritline-remove)")).to_have_count(0)
                print(f"PASS {route}: packaged install, SHA-256, disable, re-scan, enable, remove, conflict", flush=True)
            for folder in ROUTES.values():
                assert (install / folder / "mods/Achievements.dll").read_bytes() == PLACEHOLDER
            print("PASS four independent test roots and 1040/820 layouts", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exe", type=Path)
    parser.add_argument("runtime_root", type=Path, help="Parent of the four runtime directories")
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    check(args.exe, args.runtime_root, args.screenshots)
