"""Build the GPL native garage plugin and stage its verified SDL input runtime."""
import argparse
import hashlib
import io
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import urllib.request
import zipfile

HERE = Path(__file__).resolve().parent
BIN = HERE.parent / "obj"
WS = "2c019ee840cc2d46dd1c90c70483f240f263bdaf"
SDK = "d75abb73f8affbc707960a9db0fba9d3e24df87e"

def fetch(url, digest, name):
    path = BIN / name
    if not path.exists() or hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        with urllib.request.urlopen(url, timeout=90) as r:
            data = r.read()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError("Unexpected SHA256 for " + name)
        path.write_bytes(data)
    return zipfile.ZipFile(path)

def snapshot(url, rev, name, local):
    source = local or BIN / (name + "-git")
    if not source.exists():
        subprocess.run(["git", "init", "-q", str(source)], check=True)
    if subprocess.run(["git","-C",str(source),"cat-file","-e",rev],capture_output=True).returncode:
        subprocess.run(["git","-C",str(source),"fetch","--depth=1",url,rev],check=True)
    archive = subprocess.check_output(["git","-C",str(source),"archive",rev])
    dest = BIN / name
    with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
        tar.extractall(dest, filter="data")
    return dest

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--worldsmith",type=Path)
    parser.add_argument("--menyoo",type=Path)
    args=parser.parse_args()
    BIN.mkdir(exist_ok=True)
    ws=snapshot("https://git.gtahub.st/WorldSmith/WorldSmithTrainerVI.git",WS,"garage-source",args.worldsmith)
    sdk=snapshot("https://github.com/joeplenty/menyoo-dx12.git",SDK,"menyoo-source",args.menyoo)
    with fetch("https://github.com/nodesire7/gta6-launcher/releases/download/worldsmith-hotfix-2026.12.09/worldsmith-hotfix.zip",
               "e4b8264949a28d107ff3c01f5a7fc021dc113dc35bf8d0a73585d5195a14930c","garage-data.zip") as archive:
        for name in ["vehicle-names.txt", "property-names.tsv"]:
            entry = next(i for i in archive.namelist() if Path(i).name == name)
            (ws/"core/src"/name).write_bytes(archive.read(entry))
    # Expose only the garage menu. The independent trainer's ws_start and UI are never started.
    with (ws/"core/src/locate.rs").open("a",encoding="utf-8") as f:
        f.write("\npub(crate) fn verified_host(base: u64) -> Option<Game> { identify(base).map(|build| Game { base, build }) }\n")
    props=ws/"core/src/props.rs"
    src=props.read_text(encoding="utf-8").replace("pub fn data_text(name: &str) -> Option<String> {",
        'pub fn data_text(name: &str) -> Option<String> {\n    if name == "vehicle-names.txt" { return Some(include_str!("vehicle-names.txt").to_owned()); }')
    props.write_text(src,encoding="utf-8")
    shutil.copyfile(HERE/"display.rs", ws/"core/src/gbt_display.rs")
    shutil.copyfile(HERE/"menu.rs", ws/"core/src/gbt_garage.rs")
    shutil.copyfile(HERE/"roster.rs", ws/"core/src/gbt_roster.rs")
    shutil.copyfile(HERE/"summon.rs", ws/"core/src/gbt_summon.rs")
    shutil.copyfile(HERE/"edit.rs", ws/"core/src/gbt_edit.rs")
    # Share WorldSmith's record-based summon before its phone-registration step.
    with tempfile.TemporaryDirectory() as work:
        stage = Path(work)
        (stage/"core/src").mkdir(parents=True)
        (stage/"core/src/garage.rs").write_bytes((ws/"core/src/garage.rs").read_text(encoding="utf-8").encode())
        patch = stage/"summon.patch"
        patch.write_bytes((HERE/"summon-record.patch").read_text(encoding="utf-8").encode())
        subprocess.run(["git", "apply", "--whitespace=nowarn", str(patch)], cwd=stage, check=True)
        shutil.copyfile(stage/"core/src/garage.rs", ws/"core/src/garage.rs")
    garage = ws/"core/src/garage.rs"
    garage.write_text(garage.read_text(encoding="utf-8").replace("fn shown_spots(", "pub(crate) fn shown_spots(").replace("fn cars_with_serial(", "pub(crate) fn cars_with_serial(").replace("fn parking_slot(", "pub(crate) fn parking_slot(").replace("fn vehicle_of_handle(", "pub(crate) fn vehicle_of_handle("), encoding="utf-8")
    lib=ws/"core/src/lib.rs"
    lib.write_text(lib.read_text(encoding="utf-8").replace("#[unsafe(no_mangle)]", ""),encoding="utf-8")
    with (ws/"core/src/lib.rs").open("a",encoding="utf-8") as f: f.write("\nmod gbt_garage;\nmod gbt_roster;\nmod gbt_summon;\nmod gbt_edit;\n")
    with (ws/"core/Cargo.toml").open("a",encoding="utf-8") as f:
        f.write('\n[dependencies.menyoo-plugin-sdk]\npath = "'+(sdk/"crates/menyoo-plugin-sdk").as_posix()+'"\n')
    # Keep the upstream dependency lock; add only the pinned local SDK.
    lock=ws/"Cargo.lock"
    src=lock.read_text().replace('name = "worldsmith-core"\nversion = "0.1.0"\ndependencies = [',
        'name = "worldsmith-core"\nversion = "0.1.0"\ndependencies = [\n "menyoo-plugin-sdk",')
    lock.write_text(src+'\n[[package]]\nname = "menyoo-plugin-sdk"\nversion = "0.1.0"\n',encoding="utf-8")
    subprocess.run(["cargo","+1.99.1-x86_64-pc-windows-msvc","build","--locked","--release","-p","worldsmith-core","--target","x86_64-pc-windows-msvc"],cwd=ws,check=True)
    subprocess.run(["cargo","+1.99.1-x86_64-pc-windows-msvc","test","--locked","--release","-p","worldsmith-core","--target","x86_64-pc-windows-msvc","--lib","gbt_"],cwd=ws,check=True)
    shutil.copyfile(ws/"target/x86_64-pc-windows-msvc/release/worldsmith_core.dll",BIN/"GBTGarage.dll")
    with fetch("https://github.com/libsdl-org/SDL/releases/download/release-3.2.28/SDL3-3.2.28-win32-x64.zip",
               "fb620c8a98f66ac46a9c9a4ea486c53eae82c5bbe1625cf55e87fd96e7a00d04","sdl.zip") as archive:
        (BIN/"SDL3.dll").write_bytes(archive.read("SDL3.dll"))
        (BIN/"SDL-LICENSE.txt").write_bytes(archive.read("LICENSE.txt"))

if __name__ == "__main__": main()
