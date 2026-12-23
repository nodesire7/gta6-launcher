"""Exercise real profile controls and track switches with an isolated packaged launcher."""

import json
from pathlib import Path
import shutil
import tempfile

from playwright.sync_api import Error, expect, sync_playwright

from desktop_lobby_e2e import invoke
from steam_desktop_ui import isolated_page
from track_settings_ui import dismiss_dialogs, switch_track

EXE = Path(__file__).resolve().parents[3] / "bin/GTA6中文启动器.exe"
SOURCE = Path(r"F:\Game\GTA 6")


def exercise(page, root):
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.set_default_timeout(6000)
    dismiss_dialogs(page)
    saves = root / "profile/saves"
    ini = saves / "7952987A/settings.ini"
    profile = page.locator("#settings-profile")

    def config():
        return invoke(page, "bootstrap", {})["config"]

    def edit(current, kind, name=None):
        action = {"kind": kind}
        if name is not None:
            action["name"] = name
        return invoke(page, "edit_profile", {"config": current, "action": action})

    def select(name):
        page.locator('[popovertarget="settings-profile-bar"]').click()
        page.locator("#settings-profile-trigger").click()
        index = profile.evaluate("(select, name) => [...select.options].findIndex(o => o.value === name)", name)
        assert index >= 0, name
        page.locator(f'[role="option"][data-index="{index}"]').click()
        if name:
            expect(profile).to_have_value(name)

    def settings(track="vodka"):
        return invoke(page, "load_settings", {"dataDir": str(saves), "track": track})

    page.locator("#tab-Settings").click()
    expect(profile).to_have_value("Default")
    page.locator('[data-settings-tab="display"]').click()
    page.locator('#row-noLetterbox label.switch').click()
    expect(profile).to_have_value("Profile 1")
    select("")
    page.locator("#profile-name").fill("测试配置")
    page.locator("#new-profile button[type=submit]").click()
    expect(profile).to_have_value("测试配置")
    assert config()["launch"]["noLetterbox"] is True
    invoke(page, "save_settings", {"dataDir": str(saves), "track": "vodka", "changes": {"frame_pacing": "off"}})
    # As with F10, make an external edit in the live INI after the launcher wrote its store.
    with ini.open("a", encoding="utf-8") as live:
        live.write("\nframe_rate = 30\n")
    expect(page.locator('[data-seg-key="frame_rate"][data-seg-value="30"]')).to_have_attribute("aria-pressed", "true")
    select("Default")
    assert config()["launch"]["noLetterbox"] is False
    assert "frame_pacing" not in settings()
    select("测试配置")
    current = config()
    assert current["launch"]["noLetterbox"] is True
    assert settings()["frame_rate"] == "30" and settings()["frame_pacing"] == "off"
    print("PASS automatic fork, Unicode profile, F10 capture and Default round-trip", flush=True)

    switch_track(page, "morebetter", "Larp-MoreBetter")
    page.locator("#tab-Settings").click()
    expect(profile).to_have_count(0)
    foreign = config()
    assert foreign["selectedLaunchTrack"] == "morebetter"
    assert foreign["launch"]["noLetterbox"] is False
    assert foreign["trackLaunches"]["vodka"]["noLetterbox"] is True
    assert "frame_pacing" not in ini.read_text(encoding="utf-8")
    for stale in (current, foreign):
        try:
            edit(stale, "select", "Default")
        except Error as exc:
            assert "profile-busy" in str(exc), exc
        else:
            raise AssertionError("An inactive VODKA profile changed another track")
    invoke(page, "save_settings", {"dataDir": str(saves), "track": "morebetter", "changes": {"frame_rate": "40"}})
    switch_track(page, "vodka", "VODKA")
    page.locator("#tab-Settings").click()
    expect(profile).to_have_value("测试配置")
    current = config()
    assert current["selectedLaunchTrack"] == "vodka" and current["launch"]["noLetterbox"]
    assert settings()["frame_rate"] == "30" and settings()["frame_pacing"] == "off"
    assert settings("morebetter")["frame_rate"] == "40"
    print("PASS per-track launch options, INI ownership, stale profile rejection and reactivation", flush=True)

    target = root / "配置 测试.json"
    invoke(page, "export_profile", {"config": current, "path": str(target)})
    exported = json.loads(target.read_text(encoding="utf-8"))
    assert exported["settings"]["frame_rate"] == "30" and exported["launch"]["noLetterbox"]
    imported, values = edit(current, "import", str(target))
    assert imported["activeProfile"] == "测试配置 (2)" and values["frame_pacing"] == "off"
    renamed, _ = edit(imported, "rename", "重命名")
    deleted, _ = edit(renamed, "delete")
    assert deleted["activeProfile"] == "Default" and "重命名" not in deleted["profiles"]
    assert deleted["trackLaunches"] == current["trackLaunches"]
    assert settings("morebetter")["frame_rate"] == "40"
    assert not errors, errors
    print("PASS IPC export/import, duplicate names, rename and delete", flush=True)


def main():
    with tempfile.TemporaryDirectory(prefix="gbt-profiles-", ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
        root = Path(tmp).resolve()
        (root / "Gamefile").mkdir()
        (root / "Gamefile/game_scarlett_master.exe").touch()
        for path in ("VODKA/vodka.exe", "VODKA/CHANGELOG.md", "Larp-MoreBetter/BUILD.txt"):
            (root / path).parent.mkdir(exist_ok=True, parents=True)
            shutil.copyfile(SOURCE / path, root / path)
        (root / "Larp-MoreBetter/bin").mkdir()
        (root / "Larp-MoreBetter/bin/larp.exe").touch()
        exe = Path(shutil.copyfile(EXE, root / "launcher-test.exe"))
        with isolated_page(pw, root, exe) as (page, _):
            exercise(page, root)


if __name__ == "__main__":
    main()
