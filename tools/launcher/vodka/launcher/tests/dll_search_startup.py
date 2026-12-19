"""The packaged launcher starts beside mod proxy DLLs without loading them."""
import os
import shutil
import struct
import subprocess
import tempfile
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
HELPER_DIR = BASE.parents[1]
EXE = HELPER_DIR / "bin" / "GTA6中文启动器.exe"
PROXIES = ("winmm.dll", "dxgi.dll", "d3d12.dll", "version.dll", "dinput8.dll")
LOAD_LIBRARY_SEARCH_SYSTEM32 = 0x800


def rva_to_offset(data, sections, rva):
    for va, virtual_size, raw_size, raw_ptr in sections:
        if va <= rva < va + max(virtual_size, raw_size):
            return raw_ptr + rva - va
    raise AssertionError(f"RVA {rva:#x} is not in a section")


def dependent_load_flags(path):
    data = Path(path).read_bytes()
    pe = struct.unpack_from("<I", data, 0x3C)[0]
    assert data[pe:pe + 4] == b"PE\0\0"
    coff = pe + 4
    optional = coff + 20
    assert struct.unpack_from("<H", data, optional)[0] == 0x20B  # PE32+
    section_count = struct.unpack_from("<H", data, coff + 2)[0]
    optional_size = struct.unpack_from("<H", data, coff + 16)[0]
    sections = []
    for i in range(section_count):
        at = optional + optional_size + 40 * i
        virtual_size, va, raw_size, raw_ptr = struct.unpack_from("<IIII", data, at + 8)
        sections.append((va, virtual_size, raw_size, raw_ptr))
    load_config_rva = struct.unpack_from("<I", data, optional + 112 + 10 * 8)[0]
    assert load_config_rva
    load_config = rva_to_offset(data, sections, load_config_rva)
    return struct.unpack_from("<H", data, load_config + 78)[0]


def launch(exe, cwd, local):
    env = {**os.environ, "LOCALAPPDATA": str(local)}
    return subprocess.run([str(exe), "--read-version"], cwd=cwd, env=env, capture_output=True, timeout=60)


def main():
    assert EXE.is_file(), "build the launcher first"
    assert dependent_load_flags(EXE) == LOAD_LIBRARY_SEARCH_SYSTEM32, "static imports are not System32-only"
    with tempfile.TemporaryDirectory(prefix="gbt-dll-search-", ignore_cleanup_errors=True) as tmp:
        root = Path(tmp).resolve()
        local = root / "local"
        clean = root / "clean"
        clean.mkdir()
        exe = clean / "GTA6中文启动器.exe"
        shutil.copyfile(EXE, exe)
        assert launch(exe, clean, local).returncode == 0, "clean launcher failed to start"

        # Choosing any of these from the exe's folder would fail the load or stop startup.
        for name in PROXIES:
            (clean / name).write_bytes(b"not a Windows library")
        (clean / "unrelated-extra.dll").write_bytes(b"not imported by the launcher")
        cp = launch(exe, clean, local)
        assert cp.returncode == 0, (hex(cp.returncode & 0xFFFFFFFF), cp.stderr[:500])

    print("PASS packaged launcher ignores invalid proxy DLLs beside it and keeps System32 import search")


if __name__ == "__main__":
    main()
