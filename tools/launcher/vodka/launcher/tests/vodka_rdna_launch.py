"""VODKA RDNA is a separate flat-layout AMD fork launched by its own play.ps1."""
import json
import os
import subprocess
import tempfile
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
HELPER_DIR = BASE.parents[1]
HELPER = HELPER_DIR / "obj" / "GbtTools.exe"
EXE = HELPER_DIR / "bin" / "GTA6中文启动器.exe"


def run_helper(install, env, *args):
    out = subprocess.run(
        [str(HELPER), "--gbt", str(install / "launcher.exe"), *args],
        capture_output=True, env=env, timeout=120,
    )
    assert out.returncode == 0, out.stderr.decode("utf-8", "replace")
    return json.loads(out.stdout.decode("utf-8"))


def main():
    assert HELPER.is_file() and EXE.is_file(), "build the launcher first"
    with tempfile.TemporaryDirectory(prefix="gbt-rdna-", ignore_cleanup_errors=True) as tmp:
        import shutil
        base = Path(tmp).resolve()
        install = base / "install"
        install.mkdir()
        shutil.copyfile(EXE, install / "launcher.exe")
        root = install / "VODKA-RDNA"
        (root / "scripts").mkdir(parents=True)
        for name in ("vodka.exe", "vodka-launcher.exe", "vodka-znver5.exe", "play.ps1", "scripts/get-runtimes.ps1"):
            (root / name).write_text("fixture\n", encoding="utf-8")
        (root / "CHANGELOG.md").write_text("# Changelog\n\n## 1.4.2 — fixture\n", encoding="utf-8")
        game = install / "Gamefile"
        game.mkdir()
        (game / "game_scarlett_master.exe").touch()
        (game / "bindings.ini").touch()
        data = base / "saves"
        data.mkdir()
        roaming = base / "roaming"
        (roaming / "larp-launcher").mkdir(parents=True)
        (roaming / "larp-launcher" / "config.ini").write_text(
            "track=vodka-rdna\nmanual_root=%s\nmanual_game=%s\nsave_data_dir=%s\n" % (root, game, data),
            encoding="utf-8")
        env = dict(os.environ, APPDATA=str(roaming), LOCALAPPDATA=str(base / "local"), USERPROFILE=str(base / "user"))
        run_helper(install, env, "set-save", str(data))
        state = run_helper(install, env, "state", "")
        rdna = next(track for track in state["tracks"] if track["id"] == "vodka-rdna")
        assert rdna["installed"] and rdna["version"] == "v1.4.2", rdna

        plan = run_helper(install, env, "prepare", "vodka-rdna", str(game), "series-s")
        assert Path(plan["exe"]).name.lower() == "powershell.exe", plan["exe"]
        assert plan["args"][:4] == ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]
        assert plan["args"][4] == str(root / "play.ps1")
        assert plan["args"][-4:] == ["-Game", str(game), "-Console", "series-s"]
        assert plan["data"] == str(data)
        assert plan["env"]["LARP_DATA_DIR"] == str(data)
        assert plan["env"]["LARP_CACHE_DIR"] == str(root / "cache")
        assert plan["env"]["LARP_MNK_BINDINGS"] == str(game / "bindings.ini")
        assert "LARP_FRAME_RATE" not in plan["env"] and "LARP_DLSS_PATH" not in plan["env"]
        assert (root / "cache").is_dir() and (root / "logs").is_dir()
        assert run_helper(install, env, "prepare", "vodka-rdna", str(game), "series-s") == plan

        shaders = run_helper(install, env, "shader-target", "vodka-rdna", str(game))
        assert shaders["exe"] == str(root / "vodka.exe"), shaders
        print("PASS VODKA RDNA is recognized and launched through its official play.ps1")


if __name__ == "__main__":
    main()
