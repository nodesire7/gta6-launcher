"""More Better 0.7 must be started through its official Frontier launch.ps1.

The launcher supplies only the localized runtime slot and its overlay/input
environment; options.ini, settings.ini and the frame-generation guard come from
the official script. This reproduces the reported 30 FPS regression: the old
reconstructed 0.6 environment never set LARP_FG_BACKEND=streamline.
"""
import hashlib
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
HELPER_DIR = BASE.parents[1]
HELPER = HELPER_DIR / "obj" / "GbtTools.exe"
EXE = HELPER_DIR / "bin" / "GTA6中文启动器.exe"
SRC = Path(os.environ.get("GBT_MOREBETTER_INSTALL", r"F:\Game\GTA 6\Larp-MoreBetter"))
RUNTIME_DIR = Path(os.environ.get("LOCALAPPDATA", "")) / "GBTGame" / "Launcher" / "morebetter-zh" / "0.7.0-experimental"
RUNTIME_NAME = "larp-more-better-v0.7.0-experimental-zh.exe"
RUNTIME_SHA = "38b92a798c8a955aa1c338cca6dbb64f5ebed87f621892489370bd9259a4dbc8"


def link_tree(src, dst):
    for path in src.rglob("*"):
        rel = path.relative_to(src)
        if rel.parts[0].lower() in ("cache", "logs", "mods", "bug-reports", "data"):
            continue
        target = dst / rel
        if path.is_dir():
            target.mkdir(parents=True, exist_ok=True)
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        try:
            os.link(path, target)
        except OSError:
            shutil.copyfile(path, target)


def run_helper(install, env, *args):
    out = subprocess.run(
        [str(HELPER), "--gbt", str(install / "launcher.exe"), *args],
        capture_output=True, env=env, timeout=300,
    )
    assert out.returncode == 0, out.stderr.decode("utf-8", "replace")
    return json.loads(out.stdout.decode("utf-8"))


def main():
    assert HELPER.is_file() and EXE.is_file(), "build the launcher first"
    runtime = Path(os.environ.get("GBT_MOREBETTER_ZH_RUNTIME", str(RUNTIME_DIR / RUNTIME_NAME)))
    assert runtime.is_file() and hashlib.sha256(runtime.read_bytes()).hexdigest() == RUNTIME_SHA
    assert (SRC / "bin" / "BUILD.txt").is_file(), "install More Better 0.7 first"

    with tempfile.TemporaryDirectory(prefix="gbt-mb07-launch-", dir=str(BASE), ignore_cleanup_errors=True) as tmp:
        base = Path(tmp).resolve()
        install = base / "install"
        install.mkdir()
        shutil.copyfile(EXE, install / "launcher.exe")
        root = install / "Larp-MoreBetter"
        link_tree(SRC, root)
        (root / ".gbt-track").write_text("morebetter\n", encoding="utf-8")
        game = install / "Gamefile"
        game.mkdir()
        (game / "game_scarlett_master.exe").touch()
        data = base / "saves"
        data.mkdir()
        local = base / "local"
        cache = local / "GBTGame" / "Launcher" / "morebetter-zh" / "0.7.0-experimental"
        cache.mkdir(parents=True)
        shutil.copyfile(runtime, cache / RUNTIME_NAME)
        shutil.copyfile(RUNTIME_DIR / "zh-CN.tsv", cache / "zh-CN.tsv")
        roaming = base / "roaming"
        (roaming / "larp-launcher").mkdir(parents=True)
        (roaming / "larp-launcher" / "config.ini").write_text(
            "track=morebetter\nmanual_root=%s\nmanual_game=%s\nsave_data_dir=%s\n" % (root, game, data),
            encoding="utf-8")
        env = dict(os.environ, APPDATA=str(roaming), LOCALAPPDATA=str(local), USERPROFILE=str(base / "user"))
        run_helper(install, env, "set-save", str(data))

        plan = run_helper(install, env, "prepare", "morebetter", str(game), "series-s")
        assert Path(plan["exe"]).name.lower() == "powershell.exe", plan["exe"]
        assert plan["args"][:4] == ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]
        assert plan["args"][plan["args"].index("-Build") + 1] == "bench"
        assert plan["data"] == str(data)
        assert (root / "bin" / "larp-bench.exe").is_file()
        assert hashlib.sha256((root / "bin" / "larp-bench.exe").read_bytes()).hexdigest() == RUNTIME_SHA
        assert (root / "bin" / "larp.exe").read_bytes() == (SRC / "bin" / "larp.exe").read_bytes()
        assert (root / "game-dir.txt").read_text(encoding="utf-8-sig") == str(game.resolve())
        toolenv = Path(plan["args"][plan["args"].index("-ToolEnv") + 1]).read_text(encoding="utf-8-sig")
        assert "LARP_ZH_OVERLAY=" in toolenv and "LARP_MNK_BINDINGS=" in toolenv
        assert "-DataRoot" in plan["args"]
        assert run_helper(install, env, "prepare", "morebetter", str(game), "series-s") == plan
        print("PASS More Better 0.7 uses official launch.ps1 with localized bench slot and overlay env")


if __name__ == "__main__":
    main()
