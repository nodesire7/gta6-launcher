"""Regression test with verified upstream 1.0 and 1.1 assets, no real user files."""
from meritline_desktop_ui import (
    Path, argparse, sha256, shutil, tempfile, sync_playwright, expect, isolated_page,
    copy_runtimes, route_page, DIGEST, invoke,
)


def check(launcher, source, assets):
    with tempfile.TemporaryDirectory(prefix="gbt-achievements-upgrade-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        root = Path(tmp).resolve()
        copy_runtimes(source, root)
        exe = Path(shutil.copyfile(launcher, root / "launcher-test.exe"))
        with isolated_page(pw, root, exe) as (page, _):
            home = root / "profile/AppData/Local"
            cache = home / f"GBTGame/Launcher/meritline-{DIGEST}.bin"
            cache.parent.mkdir(exist_ok=True, parents=True)
            assert sha256((assets / "Achievements.dll").read_bytes()).hexdigest() == DIGEST
            shutil.copyfile(assets / "Achievements.dll", cache)
            data = home / "victory/Achievements/fixture"
            data.parent.mkdir(parents=True)
            data.write_bytes(b"keep my progress")
            for route, folder, version, ext in (
                ("vodka", "VODKA", "1.0.0", ".off"),
                ("amd", "Larp-AMD", "1.1.0", ""),
            ):
                mods = root / folder / "mods"
                mods.mkdir(exist_ok=True)
                plugin = mods / ("Achievements.dll" + ext)
                shutil.copyfile(assets / (version + ".bin"), plugin)
                card, _ = route_page(page, root, route)
                expect(card).to_contain_text("v" + version)
                card.locator("#meritline-update").click()
                try:
                    expect(card.locator("#meritline-remove")).to_be_enabled(timeout=15_000)
                except AssertionError:
                    print(page.locator("body").inner_text(), flush=True)
                    raise
                assert sha256(plugin.read_bytes()).hexdigest() == DIGEST
                assert "MIT License" in (mods / "Meritline-LICENSE.txt").read_text(encoding="utf-8")
                if ext:
                    assert not (mods / "Achievements.dll").exists()
                    card.locator("#meritline-enable").click()
                    expect(card.locator("#meritline-disable")).to_be_enabled(timeout=20_000)
                card.locator("#meritline-remove").click()
                expect(card.locator("#meritline-install")).to_be_enabled(timeout=20_000)
                assert data.read_bytes() == b"keep my progress"
                print("PASS upgrade from", version, "preserved state, license and local progress", flush=True)
            # Reject a stale selection and an unrelated, externally-managed copy.
            config = invoke(page, "bootstrap", {})["config"]
            try:
                invoke(page, "meritline_action", {"track": "amd", "root": str(root/"VODKA"),
                                                   "config": config, "action": "install"})
            except Exception as e:
                assert "线路已变化" in str(e), e
            else:
                raise AssertionError("stale selection not rejected")
            shared = home / "larp/mods/Achievements.dll"
            shared.parent.mkdir(parents=True, exist_ok=True)
            shared.write_bytes(b"external")
            page.locator("#meritline [data-action=mods-refresh]").click()
            expect(card).to_contain_text("其他模组目录已有", timeout=20_000)
            expect(card.locator("#meritline-install")).to_have_count(0)
            assert shared.read_bytes() == b"external"
            print("PASS shared conflict and stale track rejection")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exe", type=Path)
    parser.add_argument("runtime_root", type=Path)
    parser.add_argument("assets", type=Path, help="Directory with 1.0.0.bin, 1.1.0.bin and 1.2.0 Achievements.dll")
    args = parser.parse_args()
    check(args.exe, args.runtime_root, args.assets)
