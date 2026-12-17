"""Run the packaged Mods page with real file operations inside a temporary installation."""
import argparse
from pathlib import Path
import shutil
import tempfile

from playwright.sync_api import expect, sync_playwright

from desktop_lobby_e2e import invoke
from steam_desktop_ui import isolated_page


def check(launcher: Path, runtime: Path) -> None:
    with tempfile.TemporaryDirectory(prefix="gbt-mods-ui-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        install = Path(tmp)
        exe = Path(shutil.copyfile(launcher, install / "launcher-test.exe"))
        vodka = install / "VODKA"
        vodka.mkdir()
        for name in ("vodka.exe", "CHANGELOG.md"):
            shutil.copyfile(runtime / name, vodka / name)
        mods, plugins, scripts = (vodka / name for name in ("mods", "plugins", "scripts"))
        for directory in (mods, plugins, scripts):
            directory.mkdir()
        (mods / "Example.asi").write_bytes(b"native test fixture")
        (vodka / "vise_core.dll").write_bytes(b"")
        (vodka / "xinput1_4.dll").write_bytes(
            b"MZ...vise_core_bootstrap\0" + "VISE_XINPUT_NO_BOOTSTRAP\0".encode("utf-16le"))
        (plugins / "vise-luau.asi").write_bytes(b"plugin test fixture")
        (scripts / "demo.luau").write_text("-- fixture", encoding="utf-8")
        with isolated_page(pw, install, exe) as (page, context):
            page.locator("#tab-Mods").click()
            expect(page.locator("#tab-Mods")).to_contain_text("模组")
            expect(page.locator(".mods-page")).to_be_visible()
            cdp = context.new_cdp_session(page)
            for width, height in ((1040, 700), (820, 560)):
                cdp.send("Emulation.setDeviceMetricsOverride", {
                    "width": width, "height": height, "deviceScaleFactor": 1, "mobile": False})
                assert page.evaluate("""() => [document.documentElement, document.querySelector('.mods-page')]
                    .every(el => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth + 1)""")
            cdp.send("Emulation.clearDeviceMetricsOverride")
            for label, active, parked in (
                ("Example.asi", mods / "Example.asi", mods / "Example.asi.disabled"),
                ("vise-luau.asi", plugins / "vise-luau.asi", plugins / ".disabled/vise-luau.asi"),
                ("demo.luau", scripts / "demo.luau", scripts / ".disabled/demo.luau"),
                ("VISE", vodka / "xinput1_4.dll", vodka / "xinput1_4.dll.off"),
            ):
                switch = page.get_by_role("switch", name=label, exact=True)
                expect(switch).to_be_checked()
                switch.locator("..").click()
                expect(switch).to_be_enabled()
                expect(switch).not_to_be_checked()
                assert parked.is_file() and not active.exists()
                switch.locator("..").click()
                expect(switch).to_be_enabled()
                expect(switch).to_be_checked()
                assert active.is_file() and not parked.exists()
            native = page.locator('[data-mod*="%22native%22"]')
            native.locator("..").click()
            expect(native).to_be_enabled()
            expect(native).not_to_be_checked()
            assert invoke(page, "bootstrap", {})["config"]["launch"]["disableNativeMods"] is True
            page.locator("#tab-Play").click()
            page.locator("#gbt-track").select_option("amd")
            expect(page.locator("#gbt-track")).to_be_enabled(timeout=30_000)
            page.locator("#tab-Mods").click()
            expect(page.locator("#pane")).to_contain_text("VODKA v0.7.0")
            expect(page.locator("[data-mod]")).to_have_count(0)
            expect(page.locator("#tab-Trainers")).to_be_visible()
            expect(page.locator("#tab-Multiplayer")).to_be_visible()
            print("PASS packaged VODKA native, VISE, plugin and script file round trips, persisted global toggle and track isolation")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exe", type=Path)
    parser.add_argument("runtime", type=Path, help="An extracted upstream VODKA 0.7 installation")
    args = parser.parse_args()
    check(args.exe, args.runtime)
