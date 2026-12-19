"""The launcher runs a separate localized VODKA runtime and leaves official files untouched."""
import hashlib
import json
import os
import subprocess
import tempfile
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
HELPER_DIR = BASE.parents[1]
HELPER = HELPER_DIR / "obj" / "GbtTools.exe"
EXE = HELPER_DIR / "bin" / "GTA6中文启动器.exe"
DICTIONARY = HELPER_DIR / "vodka-zh" / "zh-CN.tsv"
OFFICIAL = Path(os.environ.get("GBT_VODKA_OFFICIAL", r"F:\Game\GTA 6\VODKA\vodka.exe"))
OFFICIAL_SHA = "f48d913f99a127c7f398f8f8f375a77fc6ed1d9192754c05b188052cdefda0a5"
RUNTIME_NAME = "vodka-zh-0.8.1.exe"
RUNTIME_SHA = "224088179c5297298e133a01923edbc7a946dd057ae57ea673a5aa2455ec33be"
RUNTIME_SIZE = 36131840
VERSION = "0.8.1"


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


def main():
    assert HELPER.is_file() and EXE.is_file(), "build the launcher first"
    runtime = Path(os.environ.get(
        "GBT_VODKA_ZH_RUNTIME",
        str(Path(os.environ["LOCALAPPDATA"]) / "GBTGame" / "Launcher" / "vodka-zh" / VERSION / RUNTIME_NAME),
    ))
    assert runtime.is_file(), "set GBT_VODKA_ZH_RUNTIME or download the localization pack first"
    assert runtime.stat().st_size == RUNTIME_SIZE, runtime.stat().st_size
    assert digest(runtime) == RUNTIME_SHA, "localized runtime digest mismatch"
    dictionary = DICTIONARY.read_bytes()
    assert OFFICIAL.is_file() and digest(OFFICIAL) == OFFICIAL_SHA

    with tempfile.TemporaryDirectory(prefix="gbt-vodka-zh-", ignore_cleanup_errors=True) as tmp:
        root = Path(tmp).resolve()
        local = root / "local"
        cache = local / "GBTGame" / "Launcher" / "vodka-zh" / VERSION
        cache.mkdir(parents=True)
        (cache / RUNTIME_NAME).write_bytes(runtime.read_bytes())

        # Supported official build: official exe is untouched, a separate exe
        # and the launcher-owned dictionary are supplied through the plan.
        supported = root / "supported"
        build(supported, VERSION)
        plan = call(supported, local)
        assert Path(plan["exe"]) == supported / "vodka-zh.exe", plan
        assert Path(plan["exe"]).read_bytes() == runtime.read_bytes()
        assert (supported / "vodka.exe").read_bytes() == OFFICIAL.read_bytes()
        overlay = Path(plan["env"]["LARP_ZH_OVERLAY"])
        assert overlay.is_file() and overlay.read_bytes() == dictionary
        assert plan["env"]["LARP_LANGUAGE"] == "zh-CN"
        assert call(supported, local) == plan  # idempotent

        # Different official releases or a modified official binary fall back
        # to the untouched official executable; no localized copy is staged.
        for name, version, official_bytes in [
            ("old", "0.8.0", OFFICIAL.read_bytes()),
            ("newer", "0.8.2", OFFICIAL.read_bytes()),
            ("modified", VERSION, OFFICIAL.read_bytes() + b"\0"),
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
