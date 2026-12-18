"""Victory Bogdy is installed/launched directly by our launcher, not via its own launcher.

Uses a fake installed engine and a stand-in `pwsh.exe` on PATH so the check is fast; the
real engine download is exercised separately (see release notes / helpers).
"""
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
HELPER_DIR = BASE.parents[1]
TOOLS = HELPER_DIR / "obj" / "GbtTools.exe"
EXE = HELPER_DIR / "bin" / "GTA6中文启动器.exe"


def main():
    with tempfile.TemporaryDirectory(prefix="gbt-victory-plan-", ignore_cleanup_errors=True) as tmp:
        root = Path(tmp).resolve()
        (root / "Gamefile").mkdir()
        (root / "Gamefile" / "game_scarlett_master.exe").touch()
        victory = root / "Larp-Victory"
        (victory / "scripts").mkdir(parents=True)
        shutil.copyfile(TOOLS, victory / "victory-amd.exe")
        (victory / "scripts" / "PLAY_AMD.ps1").write_text("# test\n", encoding="utf-8")
        (victory / ".gbt-victory-version").write_text("v2.4.0", encoding="utf-8")
        (victory / ".gbt-track").write_text("victory", encoding="utf-8")
        (root / "Gamefile" / "bindings.ini").write_text("Enabled = 1\n", encoding="utf-8")
        exe = root / "launcher.exe"
        shutil.copyfile(EXE, exe)
        fakebin = root / "fakebin"
        fakebin.mkdir()
        shutil.copyfile(TOOLS, fakebin / "pwsh.exe")
        env = {**os.environ, "PATH": str(fakebin) + os.pathsep + os.environ.get("PATH", "")}

        def call(action, arg):
            out = subprocess.run([str(TOOLS), "--gbt", str(exe), action, arg, str(root / "Gamefile"), "series-s"],
                                 capture_output=True, env=env, timeout=180)
            return out.returncode, out.stdout.decode("utf-8", "replace").strip(), out.stderr.decode("utf-8", "replace").strip()

        rc, out, err = call("state", "")
        state = json.loads(out)
        entry = next(t for t in state["tracks"] if t["id"] == "victory")
        assert entry["installed"] and entry["version"] == "v2.4.0", entry
        assert entry["root"] == str(victory), entry["root"]

        # A "skip" choice from another run may be remembered in the real %APPDATA%;
        # hide it for the offer check and restore it afterwards.
        versions = Path(os.environ["APPDATA"]) / "larp-launcher" / "upstream-versions.txt"
        saved = versions.read_bytes() if versions.is_file() else None
        try:
            if saved is not None:
                lines = saved.decode("utf-8", "replace").splitlines()
                kept = [l for l in lines if "victory-bogdy" not in l]
                versions.write_text("\n".join(kept) + "\n", encoding="utf-8")
            rc, out, err = call("workspace", json.dumps({"op": "offer", "track": "victory"}))
            offer = json.loads(out) if out.strip() else ""
            assert offer and offer["tag"].startswith("v") and offer["tag"] != "v2.4.0", out
            assert offer["installed"] is True and offer["currentVersion"] == "v2.4.0", out
        finally:
            if saved is not None:
                versions.write_bytes(saved)

        rc, out, err = call("prepare", "victory")
        assert rc == 0, err
        plan = json.loads(out)
        assert Path(plan["exe"]).name.lower() == "pwsh.exe" and Path(plan["exe"]).is_file(), plan["exe"]
        args = plan["args"]
        assert args[:5] == ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(victory / "scripts" / "PLAY_AMD.ps1")], args
        assert "-Executable" in args and "-GameDirectory" in args and "-Console" in args and "series-s" in args and "-NoConsole" in args, args
        assert plan["env"].get("BOGDY_MNK_BINDINGS") == str(root / "Gamefile" / "bindings.ini"), plan["env"]
        print("PASS victory engine is installed/launched directly (state, catalogue offer, pwsh PLAY_AMD plan)")


if __name__ == "__main__":
    main()
