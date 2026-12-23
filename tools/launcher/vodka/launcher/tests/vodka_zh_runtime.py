"""The launcher runs a separate localized VODKA runtime and leaves official files untouched."""
import hashlib
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
HELPER_DIR = BASE.parents[1]
HELPER = HELPER_DIR / "obj" / "GbtTools.exe"
EXE = HELPER_DIR / "bin" / "GTA6中文启动器.exe"
DICTIONARY = HELPER_DIR / "vodka-zh" / "zh-CN.tsv"
OFFICIAL = Path(os.environ.get("GBT_VODKA_OFFICIAL", r"F:\Game\GTA 6\VODKA\vodka.exe"))
OFFICIAL_SHA = "b9df5fb8354f0c940c2549e86c330996f026f0b571927f3e58c8b7a2148aa346"
VERSION = "0.9.1"
RUNTIME_NAME = f"vodka-zh-{VERSION}.exe"
RUNTIME_SHA = "cb5828dac31fe9b2fd9f56a12021721a4c30435570fb40e9aa7f54e537f9ffc7"
RUNTIME_SIZE = 39977472


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def build(root, version):
    root.mkdir(parents=True)
    (root / "vodka.exe").write_bytes(OFFICIAL.read_bytes())
    (root / ".gbt-vodka-version").write_text("v" + version, encoding="utf-8")


def call(root, local):
    env = dict(os.environ)
    env["LOCALAPPDATA"] = str(local)
    out = subprocess.run(
        [str(HELPER), "--gbt", str(EXE), "vodka-zh", str(root)],
        capture_output=True, env=env, timeout=120,
    )
    assert out.returncode == 0, out.stderr.decode("utf-8", "replace")
    return json.loads(out.stdout.decode("utf-8"))


def check_dictionary():
    dictionary = DICTIONARY.read_bytes()
    keys = set()
    for line in dictionary.decode("utf-8").splitlines():
        source, value, *mode = line.split("\t")
        assert source and source not in keys and value, line
        keys.add(source)
        if mode:
            assert mode == ["p"] and "{}" in source, line
            assert set(map(int, re.findall(r"\{(\d+)\}", value))) == set(range(source.count("{}"))), line
    assert {"Smooth frame pacing", "Colour filter", "16x anisotropic filtering",
            "Texture sharpness", "Full-detail reflections", "Performance overlay key",
            "Aircraft roll right", "VRAM used", " / {} GiB target"} <= keys
    for suffix in ["detail", "style", "strength", "passes", "skin detail", "local tone", "auto mask", "preset"]:
        assert "Neural Rendering " + suffix in keys, suffix
    return dictionary


def main():
    dictionary = check_dictionary()
    assert HELPER.is_file() and EXE.is_file(), "build the launcher first"
    assert OFFICIAL.is_file() and digest(OFFICIAL) == OFFICIAL_SHA

    with tempfile.TemporaryDirectory(prefix="gbt-vodka-zh-", ignore_cleanup_errors=True) as tmp:
        root = Path(tmp).resolve()
        local = root / "local"
        cache = local / "GBTGame" / "Launcher" / "vodka-zh" / VERSION
        cache.mkdir(parents=True)
        runtime = cache / RUNTIME_NAME
        external = os.environ.get("GBT_VODKA_ZH_RUNTIME")
        if external:  # Optional build without the embedded pack
            runtime.write_bytes(Path(external).read_bytes())

        # Supported official build: official exe is untouched, a separate exe
        # and the launcher-owned dictionary are supplied through the plan.
        supported = root / "supported"
        build(supported, "0.9.0")
        # An official portable update overwrites CHANGELOG but leaves the old
        # marker and previously installed translation binary in place.
        (supported / "CHANGELOG.md").write_text("# Changelog\n\n## 0.9.1 - Release\n", encoding="utf-8")
        (supported / "vodka-zh.exe").write_bytes(b"stale 0.9.0")
        plan = call(supported, local)
        assert Path(plan["exe"]) == supported / "vodka-zh.exe", plan
        assert runtime.stat().st_size == RUNTIME_SIZE and digest(runtime) == RUNTIME_SHA
        assert Path(plan["exe"]).read_bytes() == runtime.read_bytes()
        assert (supported / "vodka.exe").read_bytes() == OFFICIAL.read_bytes()
        overlay = Path(plan["env"]["LARP_ZH_OVERLAY"])
        assert overlay.is_file() and overlay.read_bytes() == dictionary
        assert plan["env"]["LARP_LANGUAGE"] == "zh-CN"
        assert call(supported, local) == plan  # idempotent

        if not external:
            # Restore tampered same-size copies from the embedded pack.
            for path in [runtime, supported / "vodka-zh.exe", overlay]:
                with path.open("r+b") as file:
                    file.write(b"bad")
            assert call(supported, local) == plan
            assert digest(runtime) == digest(supported / "vodka-zh.exe") == RUNTIME_SHA
            assert overlay.read_bytes() == dictionary

        assert overlay == cache.parent / "zh-CN.tsv"
        override = overlay.with_name("zh-CN.user.tsv")
        extra = "Graphics\t自定义画面\nRaw reflections\t原始反射\n"
        override.write_text(extra, encoding="utf-8")
        assert call(supported, local) == plan
        entries = overlay.read_text(encoding="utf-8").splitlines()
        assert [x for x in entries if x.startswith("Graphics\t")] == ["Graphics\t自定义画面"]
        assert "Raw reflections\t原始反射" in entries and "Display\t显示" in entries
        assert override.read_text(encoding="utf-8") == extra
        override.unlink()
        assert call(supported, local) == plan and overlay.read_bytes() == dictionary

        rdna = root / "rdna"
        build(rdna, VERSION)
        (rdna / "scripts").mkdir()
        (rdna / "scripts" / "get-runtimes.ps1").touch()
        (rdna / "play.ps1").touch()
        plan = call(rdna, local)
        assert Path(plan["exe"]) == rdna / "vodka.exe" and plan["env"] == {}
        assert not (rdna / "vodka-zh.exe").exists()

        # Different official releases or a modified official binary fall back
        # to the untouched official executable; no localized copy is staged.
        for name, version, official_bytes in [
            ("wrong-pair", "0.8.1", OFFICIAL.read_bytes()),
            ("newer", "0.9.2", OFFICIAL.read_bytes()),
            ("modified", VERSION, b"bad" + OFFICIAL.read_bytes()[3:]),
        ]:
            other = root / name
            other.mkdir()
            (other / "vodka.exe").write_bytes(official_bytes)
            (other / ".gbt-vodka-version").write_text("v" + version, encoding="utf-8")
            plan = call(other, local)
            assert Path(plan["exe"]) == other / "vodka.exe", plan
            assert plan["env"] == {}, plan["env"]
            assert not (other / "vodka-zh.exe").exists()
            assert (other / "vodka.exe").read_bytes() == official_bytes

    print("PASS VODKA uses a separate Chinese runtime and the official executable stays untouched")


if __name__ == "__main__":
    main()
