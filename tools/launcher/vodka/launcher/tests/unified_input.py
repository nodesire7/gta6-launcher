"""Unified input: one semantic profile, six native adapters, migration, backups and errors.

The C# helper is exercised as a black box through the same ``workspace`` operations the
Tauri UI uses.  Engine-level key presses cannot be automated here; the assertions cover the
real native files each engine reads, including the More Better/VODKA vehicle fix.
"""
import json
import os
import shutil
import subprocess
import tempfile
import textwrap
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
HELPER_DIR = BASE.parents[1]
HELPER = HELPER_DIR / "obj" / "GbtTools.exe"
EXE = HELPER_DIR / "bin" / "GTA6中文启动器.exe"

VODKA_BINDINGS = textwrap.dedent("""\
    # Existing VODKA bindings fixture; keep this comment.
    Enabled = 1
    Sensitivity = 0.135
    NativeAim = 1
    AimSensitivity = 0.0015
    InvertY = 0
    MenuMouse = 1
    Prompts = auto
    KeyboardDriving = 1
    VehicleAutoCenter = on
    NativeActions = 1
    WheelWeaponSwitch = 1
    Headlights = H
    QuickThrow = G
    SwitchShoulder = X
    Dive = Ctrl
    VehicleAim = Mouse2
    Horn = N
    Handbrake = Space
    AircraftYawLeft = Q
    AircraftYawRight = E
    AircraftPitchForward = Shift
    AircraftPitchBack = Ctrl
    AircraftGear = G
    Focus = CapsLock, Mouse4
    RightStickMouse = Alt
    MoveUp = W
    MoveDown = S
    MoveLeft = A
    MoveRight = D
    Sprint = 0xDE
    SprintMode = tap
    RT = Mouse1
    LT = Mouse2
    A = Shift, Enter
    B = R, Backspace
    X = Space, X
    Y = F
    LB = Tab
    RB = Q, Mouse5
    LS = Ctrl
    RS = C, Mouse3
    Menu = Esc
    View = V
    DpadUp = Up
    DpadDown = Down
    DpadLeft = Left
    DpadRight = E, Right
    LookUp = I
    LookDown = K
    LookLeft = J
    LookRight = L
    CustomVodkaKey = keep-me
    """)

PAD_SENTINEL = "03000000-0000-0000-0000-000000000000,GBT Test Pad,a:b0,b:b1,platform:Windows\n"


def parse_sections(path):
    sections = {}
    section = ""
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        text = line.strip()
        if not text or text.startswith(("#", ";")):
            continue
        if text.startswith("[") and text.endswith("]"):
            section = text[1:-1].strip()
            sections.setdefault(section, {})
            continue
        if "=" not in text:
            continue
        key, value = text.split("=", 1)
        sections.setdefault(section, {})
        sections[section][key.strip().lower()] = value.split("#", 1)[0].strip()
    return sections


def read_flat(path):
    return parse_sections(path).get("", {})


def read_unified(path):
    sections = {}
    current = None
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        text = line.strip()
        if not text or text.startswith(("#", ";")):
            continue
        if text.startswith("[") and text.endswith("]"):
            current = text[1:-1].strip()
            sections[current] = {}
            continue
        if current is not None and "=" in text:
            key, value = text.split("=", 1)
            sections[current][key.strip().lower()] = value.strip()
    return sections


def build_fixture(root):
    game = root / "Gamefile"
    game.mkdir(parents=True)
    (game / "game_scarlett_master.exe").write_bytes(b"MZ fixture")
    (game / "bindings.ini").write_text(VODKA_BINDINGS, encoding="utf-8")

    def track(folder, rel, tid, extra=None):
        folder = root / folder
        (folder / rel).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(HELPER, folder / rel)
        (folder / ".gbt-track").write_text(tid, encoding="utf-8")
        if extra:
            extra(folder)
        return folder

    vodka = track("VODKA", "vodka.exe", "vodka")
    mb = track("Larp-MoreBetter", "bin/larp.exe", "morebetter",
               lambda d: (d / "BUILD.txt").write_text("larp-more-better v0.6.3\n", encoding="utf-8"))
    nv = track("Larp", "bin/larp.exe", "nvidia",
               lambda d: (d / "BUILD.txt").write_text("larpcity larp\n", encoding="utf-8"))
    vc = track("Larp-Victory", "victory-amd.exe", "victory",
               lambda d: (d / "BUILD.txt").write_text("victory-bogdy v2.5.0\n", encoding="utf-8"))
    amd = track("Larp-AMD", "bin/larp.exe", "amd",
                lambda d: (d / "BUILD.txt").write_text("larp-amd v2026.12.06-amd-4.5.1\n", encoding="utf-8"))
    lv = track("Larp-Delusion", "bin/larp.exe", "lowvram",
               lambda d: (d / "BUILD.txt").write_text("DelusionFix v1.5.2\n", encoding="utf-8"))
    # Gamepad mapping files are deliberately untouched by unified input.
    for d in (vodka, mb):
        (d / "gbt-gamepads.txt").write_text(PAD_SENTINEL, encoding="utf-8")
    shutil.copyfile(EXE, root / "launcher-test.exe")
    return game


def call(root, op, **kw):
    payload = {"op": op, "track": "vodka"}
    payload.update(kw)
    out = subprocess.run(
        [str(HELPER), "--gbt", str(root / "launcher-test.exe"), "workspace",
         json.dumps(payload), str(root / "Gamefile"), "series-s"],
        capture_output=True, timeout=180)
    return out.returncode, out.stdout.decode("utf-8", "replace").strip(), out.stderr.decode("utf-8", "replace").strip()


def expect_ok(root, op, **kw):
    rc, out, err = call(root, op, **kw)
    assert rc == 0, f"{op} failed rc={rc}\n{out}\n{err}"
    return json.loads(out) if out else None


def expect_fail(root, op, expect, **kw):
    rc, out, err = call(root, op, **kw)
    assert rc != 0, f"{op} unexpectedly passed\n{out}\n{err}"
    combined = out + "\n" + err
    assert expect in combined, combined
    return combined


def main():
    with tempfile.TemporaryDirectory(prefix="gbt-unified-input-", ignore_cleanup_errors=True) as tmp:
        root = Path(tmp).resolve()
        game = build_fixture(root)
        original = (game / "bindings.ini").read_bytes()

        # Opening the keybind page only inspects: no native file is written until save/reset/
        # toggle/apply/launch.  (The UI uses this inspect op through a non-locking command.)
        inspected = expect_ok(root, "unified-input-inspect")
        assert inspected["enabled"] is True and inspected["profile"] == str(root / "seting" / "input-profile.ini")
        assert all(t["status"] == "pending" for t in inspected["tracks"] if t["installed"]), inspected["tracks"]
        assert not (root / "Larp-MoreBetter" / "controls.ini").exists()
        assert not (root / "Larp" / "controls.ini").exists()

        status = expect_ok(root, "unified-input-status")
        profile_path = root / "seting" / "input-profile.ini"
        assert profile_path == Path(status["profile"]), status["profile"]
        assert status["enabled"] is True and status["version"] == "1", status
        by_id = {t["id"]: t for t in status["tracks"]}
        for tid in ("vodka", "morebetter", "nvidia", "victory", "amd", "lowvram"):
            assert by_id[tid]["installed"] is True and by_id[tid]["status"] == "ok", by_id[tid]

        # The profile is seeded from the existing VODKA keys and uses semantic sections.
        profile = read_unified(profile_path)
        assert profile["General"]["enabled"] == "1"
        assert profile["Movement"] == {
            "move_forward": "W", "move_backward": "S", "move_left": "A", "move_right": "D",
            "sprint": "Shift", "jump": "Space"}, profile["Movement"]
        assert profile["Vehicle"]["keyboard_driving"] == "1"
        assert profile["Mouse"] == {"aim": "Mouse2", "shoot": "Mouse1"}, profile["Mouse"]
        assert profile["Actions"]["confirm"] == "Enter" and profile["Actions"]["reload"] == "R"
        assert profile["Actions"]["cover"] == "Q, Mouse5"
        assert profile["Actions"]["focus"] == "CapsLock, Mouse4"
        assert profile["Actions"]["look_behind"] == "C, Mouse3"
        assert profile["VehicleExtra"]["horn"] == "N"  # migrated VODKA customization
        assert profile["Extras"]["quick_throw"] == "G"

        # Shared VODKA/Victory file, plus safety of the pre-existing backup/custom fields.
        shared = read_flat(game / "bindings.ini")
        assert shared["keyboarddriving"] == "1"
        assert shared["autopadlayout"] == "1"
        assert shared["moveup"] == "W" and shared["movedown"] == "S"
        assert shared["moveleft"] == "A" and shared["moveright"] == "D"
        assert shared["a"] == "Shift, Enter" and shared["b"] == "R, Backspace, X"
        assert shared["x"] == "Space" and shared["ls"] == "Ctrl"
        assert shared["rt"] == "Mouse1" and shared["lt"] == "Mouse2"
        assert shared["sprint"] == "0xDE"  # VODKA-only unmanaged field preserved
        assert shared["customvodkakey"] == "keep-me"
        text = (game / "bindings.ini").read_text(encoding="utf-8")
        assert "# Existing VODKA bindings fixture; keep this comment." in text
        backup = root / "seting" / "backups" / "shared" / "bindings.ini.orig"
        assert backup.read_bytes() == original
        assert not list(root.glob("**/*.tmp"))
        assert by_id["victory"]["file"] == str(game / "bindings.ini")

        # More Better: keyboard driving on + W/S/A/D vehicle keys, mouse fallbacks cleared.
        mb = read_flat(root / "Larp-MoreBetter" / "controls.ini")
        assert mb["profile"] == "custom" and mb["inherit_bindings"] == "0"
        assert mb["keyboard_driving"] == "1"
        assert (mb["move_up"], mb["move_down"], mb["move_left"], mb["move_right"]) == ("W", "S", "A", "D")
        assert mb["vehicle_throttle"] == "W" and mb["vehicle_brake"] == "S", mb
        assert mb["handbrake"] == "Space" and mb["sprint"] == "Shift, Enter" and mb["crouch"] == "Ctrl"
        assert mb["jump"] == "Space" and mb["reload"] == "R, Backspace, X"
        assert mb["confirm"] == "Enter" and mb["cancel"] == "Backspace"
        assert mb["aim_key"] == "none" and mb["shoot_key"] == "none"
        mb_report = by_id["morebetter"]
        assert mb_report["file"] == str(root / "Larp-MoreBetter" / "controls.ini")
        assert "载具左转/右转分别设置" in "".join(mb_report["unsupported"])
        # The reported More Better/VODKA vehicle bug: both now drive with W/S/A/D and
        # keyboard driving; the old LMB/RMB throttle route is gone via keyboard_driving=1.
        assert shared["keyboarddriving"] == "1" and mb["keyboard_driving"] == "1"
        assert (shared["moveup"], shared["movedown"], shared["moveleft"], shared["moveright"]) == (
            mb["move_up"], mb["move_down"], mb["move_left"], mb["move_right"])
        assert mb["aim_key"] == "none" and mb["shoot_key"] == "none"

        # NVIDIA: larpcity pad-named controls mapped for the title default layout.
        nv = read_flat(root / "Larp" / "controls.ini")
        assert nv["profile"] == "custom" and nv["pad_layout"] == "classic"
        assert nv["keyboard_driving"] == "1"
        assert nv["sprint"] == "Shift, Enter" and nv["crouch"] == "Ctrl"
        assert nv["jump"] == "Space" and nv["reload"] == "R, Backspace, X"
        assert nv["aim_key"] == "none" and nv["shoot_key"] == "none"
        assert nv["flight_throttle_up"] == "W" and nv["flight_fire"] == "Space"
        assert "sprint(A)=奔跑+确认" in "".join(by_id["nvidia"]["notes"])

        # AMD: documented Darner 20-button root file, options.ini switches Darner mouse on.
        amd = read_flat(root / "Larp-AMD" / "bindings.ini")
        assert amd["a"] == "Shift, Enter" and amd["x"] == "Space" and amd["ls"] == "Ctrl", amd
        assert amd["b"] == "R, Backspace, X"
        assert amd["rt"] == "Mouse1" and amd["lt"] == "Mouse2"
        assert "keyboarddriving" not in amd, amd
        assert len(amd) == 20, amd
        assert "键盘驾驶" in "".join(by_id["amd"]["unsupported"])
        assert "darner_mouse = on" in (root / "Larp-AMD" / "options.ini").read_text(encoding="utf-8")
        assert by_id["amd"]["file"] == str(root / "Larp-AMD" / "bindings.ini")
        # options.ini did not exist in this fixture and must be restored (removed) on disable.
        assert (root / "seting" / "backups" / "amd-options" / "options.ini.absent").exists()

        # Low-vram: DelusionFix controls.ini subset (it supports keyboard_driving there).
        lv = read_flat(root / "Larp-Delusion" / "controls.ini")
        assert lv["keyboard_driving"] == "1"
        assert lv["sprint"] == "Shift, Enter" and lv["crouch"] == "Ctrl"
        assert lv["jump"] == "Space" and lv["reload"] == "R, Backspace, X"
        assert lv["aim_key"] == "none" and lv["shoot_key"] == "none"
        assert "profile" not in lv and "pad_layout" not in lv
        assert "controls.ini" in by_id["lowvram"]["notes"][0]
        assert "确认/取消/暂停/地图独立键" in "".join(by_id["lowvram"]["unsupported"])

        # Gamepad files are not modified, and no unified operation creates one.
        for d in (root / "VODKA", root / "Larp-MoreBetter"):
            assert (d / "gbt-gamepads.txt").read_text(encoding="utf-8") == PAD_SENTINEL

        # Save/persist: custom mouse bindings must reach every adapter and the unified rows.
        status = expect_ok(root, "unified-input-save",
                           changes={"Mouse.aim": "Mouse4", "Mouse.shoot": "Mouse5"})
        assert read_flat(game / "bindings.ini")["lt"] == "Mouse4"
        assert read_flat(game / "bindings.ini")["rt"] == "Mouse5"
        mb = read_flat(root / "Larp-MoreBetter" / "controls.ini")
        assert mb["aim_key"] == "Mouse4" and mb["shoot_key"] == "Mouse5", mb
        nv = read_flat(root / "Larp" / "controls.ini")
        assert nv["aim_key"] == "Mouse4" and nv["shoot_key"] == "Mouse5", nv
        lv = read_flat(root / "Larp-Delusion" / "controls.ini")
        assert lv["aim_key"] == "Mouse4" and lv["shoot_key"] == "Mouse5", lv
        rows = expect_ok(root, "unified-input")
        row_by_id = {r["id"]: r["value"] for r in rows["rows"]}
        assert row_by_id["Mouse.aim"] == "Mouse4" and row_by_id["Mouse.shoot"] == "Mouse5"
        # Invalid values are rejected without touching the file.
        before = profile_path.read_bytes()
        expect_fail(root, "unified-input-save", "统一键位配置无效",
                    changes={"Movement.move_forward": "Bad Key!"})
        assert profile_path.read_bytes() == before
        # Restore the default mouse pair before continuing.
        expect_ok(root, "unified-input-save", changes={"Mouse.aim": "Mouse2", "Mouse.shoot": "Mouse1"})
        assert read_flat(game / "bindings.ini")["lt"] == "Mouse2"
        # The keyboard-driving switch is a flag row, not a key list.
        rows = expect_ok(root, "unified-input")
        flag_row = next(r for r in rows["rows"] if r["id"] == "Vehicle.keyboard_driving")
        assert flag_row["kind"] == "flag" and flag_row["value"] == "1", flag_row
        expect_ok(root, "unified-input-save", changes={"Vehicle.keyboard_driving": "0"})
        assert read_flat(game / "bindings.ini")["keyboarddriving"] == "0"
        assert read_flat(root / "Larp-MoreBetter" / "controls.ini")["keyboard_driving"] == "0"
        assert read_flat(root / "Larp" / "controls.ini")["keyboard_driving"] == "0"
        expect_ok(root, "unified-input-save", changes={"Vehicle.keyboard_driving": "1"})
        assert read_flat(game / "bindings.ini")["keyboarddriving"] == "1"

        # Reset returns the whole profile to the documented defaults and regenerates natives.
        status = expect_ok(root, "unified-input-reset")
        profile = read_unified(profile_path)
        assert profile["VehicleExtra"]["horn"] == "G"
        assert profile["Actions"]["focus"] == "CapsLock, Mouse4"
        assert profile["Actions"]["cover"] == "Q, Mouse5"
        assert read_flat(game / "bindings.ini")["horn"] == "G"
        assert read_flat(root / "Larp-MoreBetter" / "controls.ini")["horn"] == "G"
        assert read_flat(game / "bindings.ini")["sprint"] == "0xDE"  # unmanaged native preserved

        # Toggle off restores the original shared file and removes files unified input created.
        status = expect_ok(root, "unified-input-toggle", value="0")
        assert status["enabled"] is False
        assert (game / "bindings.ini").read_bytes() == original
        for p in (root / "Larp-MoreBetter" / "controls.ini",
                  root / "Larp" / "controls.ini",
                  root / "Larp-AMD" / "bindings.ini",
                  root / "Larp-AMD" / "options.ini",
                  root / "Larp-Delusion" / "controls.ini"):
            assert not p.exists(), p
        assert (root / "seting" / "backups" / "shared" / "bindings.ini.orig").read_bytes() == original
        # Toggle on regenerates every native file from the unified profile.
        status = expect_ok(root, "unified-input-toggle", value="1")
        assert status["enabled"] is True
        assert (game / "bindings.ini").read_text(encoding="utf-8").startswith("# Generated by GTA6 Launcher unified input")
        assert (root / "Larp-MoreBetter" / "controls.ini").exists()
        assert (root / "Larp" / "controls.ini").exists()
        assert (root / "Larp-AMD" / "bindings.ini").exists()
        assert (root / "Larp-Delusion" / "controls.ini").exists()

        # Corrupt profile: an explicit error, never a silent fallback.
        good = profile_path.read_bytes()
        profile_path.write_text(good.decode("utf-8").replace("move_forward = W", "move_forward = Not A Key!"),
                                encoding="utf-8")
        expect_fail(root, "unified-input-status", "统一键位配置无效")
        profile_path.write_bytes(good)

        # Unwritable native target: report the error instead of carrying on silently.
        target = game / "bindings.ini"
        target_backup = game / "bindings.ini.saved"
        shutil.copyfile(target, target_backup)
        target.unlink()
        target.mkdir()
        expect_fail(root, "unified-input-apply", "无法写入")
        target.rmdir()
        shutil.copyfile(target_backup, target)
        target_backup.unlink()

        # Missing game directory: explicit error, no config file created.  APPDATA is
        # isolated so the helper cannot fall back to the real launcher configuration.
        with tempfile.TemporaryDirectory(prefix="gbt-unified-missing-", ignore_cleanup_errors=True) as td2, \
             tempfile.TemporaryDirectory(prefix="gbt-unified-env-", ignore_cleanup_errors=True) as td3:
            root2 = Path(td2).resolve()
            (root2 / "Gamefile").mkdir()
            shutil.copyfile(EXE, root2 / "launcher-test.exe")
            envdir = Path(td3).resolve()
            cfg = envdir / "AppData/Roaming/larp-launcher"
            cfg.mkdir(parents=True)
            (cfg / "config.ini").write_text("track=vodka\nmanual_game=" + str(root2 / "missing-game") + "\n", encoding="utf-8")
            env = {**os.environ, "APPDATA": str(envdir / "AppData/Roaming"), "USERPROFILE": str(envdir),
                   "LOCALAPPDATA": str(envdir / "AppData/Local")}
            out = subprocess.run(
                [str(HELPER), "--gbt", str(root2 / "launcher-test.exe"), "workspace",
                 json.dumps({"op": "unified-input-status", "track": "vodka"}), str(root2 / "Gamefile"), "series-s"],
                capture_output=True, timeout=180, env=env)
            combined = out.stdout.decode("utf-8", "replace") + out.stderr.decode("utf-8", "replace")
            assert out.returncode != 0 and "请先设置游戏目录" in combined, combined
            assert not (root2 / "seting").exists()

        # More Better-only migration: when no VODKA/shared bindings.ini exists, the existing
        # lmb controls.ini seeds the semantic profile while unknown native fields survive.
        with tempfile.TemporaryDirectory(prefix="gbt-unified-mb-migrate-", ignore_cleanup_errors=True) as td4:
            root4 = Path(td4).resolve()
            game4 = root4 / "Gamefile"
            game4.mkdir()
            (game4 / "game_scarlett_master.exe").write_bytes(b"MZ fixture")
            mb4 = root4 / "Larp-MoreBetter"
            (mb4 / "bin").mkdir(parents=True)
            shutil.copyfile(HELPER, mb4 / "bin" / "larp.exe")
            (mb4 / ".gbt-track").write_text("morebetter", encoding="utf-8")
            (mb4 / "BUILD.txt").write_text("larp-more-better v0.6.3\n", encoding="utf-8")
            (mb4 / "controls.ini").write_text(textwrap.dedent("""\
                # existing More Better controls fixture
                profile = custom
                inherit_bindings = 0
                keyboard_driving = 1
                move_up = I
                move_down = K
                move_left = J
                move_right = L
                sprint = Shift
                jump = Space, X
                reload = R
                cancel = Backspace
                confirm = Enter
                crouch = Ctrl
                vehicle_throttle = W
                vehicle_brake = S
                handbrake = Space
                aim_key = Mouse2
                shoot_key = Mouse1
                UnknownLmbKey = keep-me
                """), encoding="utf-8")
            shutil.copyfile(EXE, root4 / "launcher-test.exe")
            status4 = expect_ok(root4, "unified-input-status")
            profile4 = read_unified(root4 / "seting" / "input-profile.ini")
            assert profile4["Movement"]["move_forward"] == "I", profile4["Movement"]
            assert profile4["Movement"]["move_backward"] == "K"
            assert profile4["Movement"]["move_left"] == "J" and profile4["Movement"]["move_right"] == "L"
            assert profile4["Movement"]["jump"] == "Space" and profile4["Actions"]["melee"] == "X"
            assert profile4["Vehicle"]["accelerate"] == "W" and profile4["Vehicle"]["brake"] == "S"
            assert profile4["Mouse"] == {"aim": "Mouse2", "shoot": "Mouse1"}
            mb4 = read_flat(root4 / "Larp-MoreBetter" / "controls.ini")
            assert mb4["move_up"] == "I" and mb4["vehicle_throttle"] == "W"
            assert mb4["keyboard_driving"] == "1"
            assert mb4["sprint"] == "Shift, Enter" and mb4["crouch"] == "Ctrl" and mb4["jump"] == "Space"
            assert (root4 / "Larp-MoreBetter" / "controls.ini").read_text(encoding="utf-8").count("UnknownLmbKey = keep-me") == 1
            assert status4["tracks"][0]["id"] == "vodka" and status4["tracks"][3]["installed"] is True

        # More Better-only migration from a Classic PC profile: the pad-button fields
        # point at the title's Default layout (Space=A jump, Shift=LS sprint, X=melee).
        with tempfile.TemporaryDirectory(prefix="gbt-unified-mb-classic-", ignore_cleanup_errors=True) as td5:
            root5 = Path(td5).resolve()
            game5 = root5 / "Gamefile"
            game5.mkdir()
            (game5 / "game_scarlett_master.exe").write_bytes(b"MZ fixture")
            mb5 = root5 / "Larp-MoreBetter"
            (mb5 / "bin").mkdir(parents=True)
            shutil.copyfile(HELPER, mb5 / "bin" / "larp.exe")
            (mb5 / ".gbt-track").write_text("morebetter", encoding="utf-8")
            (mb5 / "BUILD.txt").write_text("larp-more-better v0.6.3\n", encoding="utf-8")
            (mb5 / "controls.ini").write_text(textwrap.dedent("""\
                profile = classic
                inherit_bindings = 0
                keyboard_driving = 1
                move_up = W
                move_down = S
                move_left = A
                move_right = D
                sprint = Space
                jump = Mouse3, B
                crouch = Shift
                reload = Ctrl
                confirm = Enter
                cancel = Backspace
                enter_vehicle = F, E
                handbrake = Space
                aim_key = Z
                shoot_key = X
                """), encoding="utf-8")
            shutil.copyfile(EXE, root5 / "launcher-test.exe")
            expect_ok(root5, "unified-input-status")
            profile5 = read_unified(root5 / "seting" / "input-profile.ini")
            assert profile5["Movement"]["jump"] == "Space", profile5["Movement"]
            assert profile5["Movement"]["sprint"] == "Shift"
            assert profile5["Actions"]["melee"] == "Mouse3, B", profile5["Actions"]
            assert profile5["Actions"]["crouch"] == "Ctrl"
            mb5 = read_flat(mb5 / "controls.ini")
            assert mb5["sprint"] == "Shift, Enter" and mb5["crouch"] == "Ctrl"
            assert mb5["jump"] == "Space", mb5
            assert mb5["reload"] == "R, Backspace, Mouse3, B"

        print("PASS unified input: profile migration (VODKA, More Better-only Modern and Classic), six native "
              "adapters, More Better/VODKA vehicle mapping, mouse mapping, gamepad preservation, "
              "save/reset, toggle restore, inspect-only status, missing-game and corrupt/unwritable "
              "error handling")


if __name__ == "__main__":
    main()
