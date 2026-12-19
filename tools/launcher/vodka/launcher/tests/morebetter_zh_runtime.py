"""The launcher runs a separate localized runtime and never rewrites More Better's official engine."""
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
DICTIONARY = HELPER_DIR / "morebetter-zh" / "zh-CN.tsv"
RUNTIME_NAME = "larp-more-better-v0.7.0-experimental-zh.exe"
RUNTIME_SHA = "38b92a798c8a955aa1c338cca6dbb64f5ebed87f621892489370bd9259a4dbc8"
RUNTIME_SIZE = 39485952
VERSION = "0.7.0-experimental"
COMMIT = "e6c0b959cc6245a8529f6a7f3e51dfee25bdc610"


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def build(root, version, commit):
    (root / "bin").mkdir(parents=True)
    (root / "bin" / "larp.exe").write_bytes(b"official engine must stay untouched")
    (root / "bin" / "BUILD.txt").write_text(
        "version={}\nengine_commit={}\n".format(version, commit), encoding="utf-8"
    )


def call(root, local):
    env = dict(os.environ)
    env["LOCALAPPDATA"] = str(local)
    out = subprocess.run(
        [str(HELPER), "--gbt", str(EXE), "morebetter-zh", str(root)],
        capture_output=True, env=env, timeout=120,
    )
    assert out.returncode == 0, out.stderr.decode("utf-8", "replace")
    return json.loads(out.stdout.decode("utf-8"))


def main():
    assert HELPER.is_file() and EXE.is_file(), "build the launcher first"
    runtime = Path(os.environ.get(
        "GBT_MOREBETTER_ZH_RUNTIME",
        str(Path(os.environ["LOCALAPPDATA"]) / "GBTGame" / "Launcher" / "morebetter-zh" / VERSION / RUNTIME_NAME),
    ))
    assert runtime.is_file(), "set GBT_MOREBETTER_ZH_RUNTIME or download the localization pack first"
    assert runtime.stat().st_size == RUNTIME_SIZE, runtime.stat().st_size
    assert digest(runtime) == RUNTIME_SHA, "localized runtime digest mismatch"
    dictionary = DICTIONARY.read_bytes()

    with tempfile.TemporaryDirectory(prefix="gbt-mb-zh-", ignore_cleanup_errors=True) as tmp:
        root = Path(tmp).resolve()
        local = root / "local"
        cache = local / "GBTGame" / "Launcher" / "morebetter-zh" / VERSION
        cache.mkdir(parents=True)
        (cache / RUNTIME_NAME).write_bytes(runtime.read_bytes())

        # Supported official build: official exe is untouched, a separate exe
        # and the launcher-owned dictionary are supplied through the plan.
        official = root / "official"
        build(official, VERSION, COMMIT)
        plan = call(official, local)
        assert Path(plan["exe"]) == official / "bin" / "larp-zh.exe", plan
        assert Path(plan["exe"]).read_bytes() == runtime.read_bytes()
        assert (official / "bin" / "larp.exe").read_bytes() == b"official engine must stay untouched"
        assert not (official / "bin" / "larp.exe.v0.6.3-official.bak").exists()
        assert sorted(p.name for p in (official / "bin").iterdir()) == [
            "BUILD.txt", "larp-zh.exe", "larp.exe",
        ]
        overlay = Path(plan["env"]["LARP_ZH_OVERLAY"])
        assert overlay.is_file() and overlay.read_bytes() == dictionary
        assert plan["env"]["LARP_LANGUAGE"] == "zh-CN"
        assert call(official, local) == plan  # idempotent

        # Different engine versions/commits are not covered by this runtime.
        for name, version, commit in [
            ("old", "0.6.3", "e605cbdbc8c0eeaef2b1f1047eb7ba71c81792c5"),
            ("other-commit", VERSION, "not-the-supported-engine"),
        ]:
            other = root / name
            build(other, version, commit)
            plan = call(other, local)
            assert Path(plan["exe"]) == other / "bin" / "larp.exe", plan
            assert not (other / "bin" / "larp-zh.exe").exists()
            assert (other / "bin" / "larp.exe").read_bytes() == b"official engine must stay untouched"
            assert plan["env"] == {}

    print("PASS More Better uses a separate Chinese runtime and the official engine stays untouched")


if __name__ == "__main__":
    main()
