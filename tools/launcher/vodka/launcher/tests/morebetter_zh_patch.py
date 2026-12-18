"""The launcher swaps More Better's official v0.6.3 engine for the Chinese Dusk Settings build."""
import hashlib
import os
import subprocess
import sys
import tempfile
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
HELPER = BASE.parents[1] / "obj" / "GbtTools.exe"
EXE = BASE.parents[1] / "bin" / "GTA6中文启动器.exe"
INSTALL = Path(r"F:\Game\GTA 6\Larp-MoreBetter\bin")
OFFICIAL = Path(os.environ.get("GBT_MOREBETTER_ZH_OFFICIAL_ENGINE", str(INSTALL / "larp.exe.v0.6.3-official.bak")))
PATCHED = Path(os.environ.get("GBT_MOREBETTER_ZH_PATCHED_ENGINE", str(INSTALL / "larp.exe")))
OFFICIAL_SHA = "516ab4598a7ffec2cd3be7a88606a6dc07d7fd79845cc230afef5a9852207405"
PATCHED_SHA = "f14377e2cfd97f7a04314791a93f7e3b16258d6518d80707bc42c5fd5c1eb664"


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def call(root, local):
    env = dict(os.environ)
    env["LOCALAPPDATA"] = str(local)
    out = subprocess.run(
        [str(HELPER), "--gbt", str(EXE), "morebetter-zh", str(root)],
        capture_output=True, env=env, timeout=120,
    )
    assert out.returncode == 0, out.stderr.decode("utf-8", "replace")
    return out


def main():
    assert HELPER.is_file() and EXE.is_file(), "build the launcher first"
    assert OFFICIAL.is_file() and digest(OFFICIAL) == OFFICIAL_SHA, "official v0.6.3 engine backup missing"
    assert PATCHED.is_file() and digest(PATCHED) == PATCHED_SHA, "patched engine missing"
    with tempfile.TemporaryDirectory(prefix="gbt-mb-zh-", ignore_cleanup_errors=True) as tmp:
        root = Path(tmp).resolve()
        local = root / "local"
        cache = local / "GBTGame" / "Launcher"
        cache.mkdir(parents=True)
        (cache / ("morebetter-0.6.3-zh-" + PATCHED_SHA + ".exe")).write_bytes(PATCHED.read_bytes())

        # Official v0.6.3 engine + cached Chinese build -> replaced, original backed up.
        official = root / "official"
        (official / "bin").mkdir(parents=True)
        (official / "bin" / "larp.exe").write_bytes(OFFICIAL.read_bytes())
        call(official, local)
        assert digest(official / "bin" / "larp.exe") == PATCHED_SHA
        assert (official / "bin" / "larp.exe.v0.6.3-official.bak").is_file()
        assert digest(official / "bin" / "larp.exe.v0.6.3-official.bak") == OFFICIAL_SHA
        call(official, local)  # already patched: a no-op
        assert digest(official / "bin" / "larp.exe") == PATCHED_SHA

        # Any other engine build (newer upstream, test fixture) is never replaced.
        unknown = root / "unknown"
        (unknown / "bin").mkdir(parents=True)
        (unknown / "bin" / "larp.exe").write_bytes(b"not the official v0.6.3 engine")
        before = digest(unknown / "bin" / "larp.exe")
        call(unknown, local)
        assert digest(unknown / "bin" / "larp.exe") == before
        assert not (unknown / "bin" / "larp.exe.v0.6.3-official.bak").exists()

    print("PASS More Better v0.6.3 official engine is replaced by the Chinese Dusk Settings build")


if __name__ == "__main__":
    main()
