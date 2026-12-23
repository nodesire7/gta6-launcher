"""Live smoke test. Fetch release metadata or install to throwaway directories, never run games."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
ROUTES = ("nvidia", "amd", "vodka-rdna", "morebetter", "vodka", "victory", "lowvram")


def test_source(track, download):
    with tempfile.TemporaryDirectory(prefix="gbt-source-", ignore_cleanup_errors=True) as tmp:
        home = Path(tmp).resolve()
        install = home / "install"
        app = install / "launcher.exe"
        game = install / "Gamefile"
        game.mkdir(parents=True)
        (game / "game_scarlett_master.exe").touch()
        shutil.copyfile(ROOT / "bin/GTA6中文启动器.exe", app)
        data, roaming = home / "data", home / "roaming"
        data.mkdir()
        (roaming / "larp-launcher").mkdir(parents=True)
        (roaming / "larp-launcher/config.ini").write_text(
            f"track={track}\\nmanual_game={game}\\nsave_data_dir={data}\\n", encoding="utf-8")
        env = dict(os.environ, APPDATA=str(roaming), LOCALAPPDATA=str(home / "local"), USERPROFILE=str(home))

        def call(action, arg=""):
            reply = subprocess.run([str(ROOT / "obj/GbtTools.exe"), "--gbt", str(app), action,
                                    arg, str(game), "series-s"], capture_output=True,
                                   timeout=500, cwd=install, env=env)
            assert reply.returncode == 0, (track, action, reply.stderr.decode("utf-8", "replace")[-500:])
            return json.loads(reply.stdout)

        def state():
            return next(item for item in call("state")["tracks"] if item["id"] == track)

        def workspace(op):
            return call("workspace", json.dumps(dict(op=op, track=track, value="manual")))

        before = state()
        assert not before["installed"] and Path(before["root"]).resolve().is_relative_to(install), before
        if track == "lowvram":
            assert before["repo"] == "DelusionalWizard/Delusion"
            if download:
                workspace("delusion-install")
                assert call("state")["delusion"]["installed"] and not state()["installed"]
            print("PASS independent Delusion setup", flush=True)
            return
        offer = workspace("offer")
        assert offer and offer["tag"] and "github.com/" not in before["repo"], (track, offer)
        print("PASS offer", track, before["repo"], offer["tag"], flush=True)
        if download:
            if track == "morebetter":
                # A 0.7 Chinese installation must survive a manual upgrade to 0.8.
                legacy = install / "Larp-MoreBetter"
                (legacy / "bin").mkdir(parents=True)
                (legacy / "bin/larp.exe").write_bytes(b"legacy")
                (legacy / "bin/BUILD.txt").write_text("version=0.7.0-experimental\n")
                assert state()["installed"] and workspace("offer")["zhSupported"] is False
            call("install", track)
            if track == "morebetter":
                assert (legacy / "bin/larp.exe").read_bytes() == b"legacy"
                assert Path(state()["root"]) != legacy
            after = state()
            assert after["installed"] and Path(after["root"]).resolve().is_relative_to(install), after
            assert not workspace("offer"), (track, after["version"], offer["tag"])
            print("PASS install and recheck", track, after["version"], flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--download", action="store_true", help="Include real package downloads and extraction")
    parser.add_argument("routes", nargs="*", help="Defaults to all seven tracks")
    args = parser.parse_args()
    with ThreadPoolExecutor(3) as pool:
        results = [pool.submit(test_source, track, args.download) for track in args.routes or ROUTES]
        for result in results:
            result.result()
